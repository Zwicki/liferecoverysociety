import { tallyMotion } from '../../../src/shared/board/voteTally';
import type { BoardDocument, BoardDocumentVersion, BoardMinutes, BoardMotion, BoardVote, GovernanceSettings } from '../../../src/shared/board/types';
import type { AuditActor } from './audit';
import { openAudit } from './audit';
import { stageAdoptVersion } from './documents';
import { boardCollection, boardDoc, runBoardTransaction, Timestamp, touchFields } from './firebaseAdmin';
import { conflict, notFound } from './http';
import { stageApproveMinutes } from './minutes';
import { activeMembers, notify, recipientsFromMembers } from './notify';

export async function nextMotionNumber(tx: FirebaseFirestore.Transaction, orgId: string): Promise<{ number: string; stage: () => void }> {
  const ref = boardDoc('lrs_board_counters', orgId);
  const snap = await tx.get(ref);
  const year = String(new Date().getFullYear());
  const byYear = (snap.exists ? (snap.get('motionSeqByYear') as Record<string, number>) : {}) || {};
  const seq = (byYear[year] || 0) + 1;
  return {
    number: `${year}-${String(seq).padStart(3, '0')}`,
    stage: () => tx.set(ref, { organizationId: orgId, motionSeqByYear: { ...byYear, [year]: seq } }, { merge: true }),
  };
}

/**
 * Close a motion: tally, lock votes, and apply side effects (approve minutes / adopt policy).
 * Used by board-motions (officers) and the daily scheduled job (expired written consents).
 */
export async function closeMotion(params: {
  orgId: string;
  motionId: string;
  actor: AuditActor;
  governance: GovernanceSettings;
  requireVotesForVoice?: boolean;
}): Promise<{ motion: BoardMotion; result: string; explanation: string }> {
  const { orgId, motionId, actor } = params;
  const out = await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actor);
    const motionRef = boardDoc('lrs_board_motions', motionId);
    const mSnap = await tx.get(motionRef);
    if (!mSnap.exists || mSnap.get('organizationId') !== orgId) throw notFound('Motion not found.');
    const motion = mSnap.data() as BoardMotion;
    if (motion.status !== 'open') throw conflict('Only an open motion can be closed.');
    const votesSnap = await tx.get(boardCollection('lrs_board_votes').where('organizationId', '==', orgId).where('motionId', '==', motionId));
    const votes = votesSnap.docs.map((d) => d.data() as BoardVote);
    if (params.requireVotesForVoice && ['voice', 'roll_call'].includes(motion.voteMethod) && votes.length === 0) {
      throw conflict('Record the votes (or "unanimous aye") before closing a voice or roll-call vote.');
    }
    const rules = motion.rulesSnapshot || params.governance;

    // Pre-read linked records for side effects (all reads before writes)
    let minutes: BoardMinutes | null = null;
    let recordingExists = false;
    let doc: BoardDocument | null = null;
    let version: BoardDocumentVersion | null = null;
    if (motion.motionType === 'approve_minutes' && motion.linkedMinutesId) {
      const s = await tx.get(boardDoc('lrs_board_minutes', motion.linkedMinutesId));
      minutes = s.exists ? (s.data() as BoardMinutes) : null;
      if (minutes) recordingExists = (await tx.get(boardDoc('lrs_board_recordings', minutes.meetingId))).exists;
    }
    if ((motion.motionType === 'adopt_policy' || motion.motionType === 'adopt_bylaw_amendment') && motion.linkedDocumentVersionId) {
      const vs = await tx.get(boardDoc('lrs_board_document_versions', motion.linkedDocumentVersionId));
      version = vs.exists ? (vs.data() as BoardDocumentVersion) : null;
      if (version) {
        const ds = await tx.get(boardDoc('lrs_board_documents', version.documentId));
        doc = ds.exists ? (ds.data() as BoardDocument) : null;
      }
    }

    const t = tallyMotion(motion, votes, rules);
    const now = Timestamp.now();
    tx.update(motionRef, { status: 'closed', closedAt: now, result: t.result, tally: t.tally, resultExplanation: t.explanation, ...touchFields(actor.uid) });
    for (const d of votesSnap.docs) tx.update(d.ref, { motionClosed: true, ...touchFields(actor.uid) });

    let sideEffect = '';
    if (t.result === 'passed' && minutes && motion.linkedMinutesId) {
      if (!['distributed', 'pending_approval'].includes(minutes.status)) throw conflict('The linked minutes are not awaiting approval.');
      await stageApproveMinutes(tx, {
        minutesId: motion.linkedMinutesId,
        minutes,
        approvedAtMeetingId: motion.meetingId || 'written_consent',
        approvedByMotionId: motionId,
        audioRetentionDays: params.governance.audioRetentionDaysAfterApproval,
        recordingExists,
        actorUid: actor.uid,
      });
      sideEffect = ' Minutes approved and locked.';
    }
    if (version && doc && motion.linkedDocumentVersionId) {
      if (t.result === 'passed') {
        stageAdoptVersion(tx, { documentId: version.documentId, doc, versionId: motion.linkedDocumentVersionId, versionNumber: version.versionNumber, adoptedByMotionId: motionId, actorUid: actor.uid });
        sideEffect = ` "${doc.title}" v${version.versionNumber} adopted.`;
      } else if (version.status === 'proposed') {
        tx.update(boardDoc('lrs_board_document_versions', motion.linkedDocumentVersionId), { status: 'draft', ...touchFields(actor.uid) });
        tx.update(boardDoc('lrs_board_documents', version.documentId), { status: doc.currentVersionId ? 'adopted' : 'in_review', ...touchFields(actor.uid) });
      }
    }

    await audit.log({
      action: 'motion.close',
      targetCollection: 'lrs_board_motions',
      targetId: motionId,
      summary: `Motion ${motion.motionNumber} ${t.result.toUpperCase()}: ${t.explanation}${sideEffect}`,
      after: { result: t.result, tally: t.tally },
    });
    audit.flush();
    return { motion, result: t.result, explanation: t.explanation, adoptedDocId: t.result === 'passed' && version ? version.documentId : null, docTitle: doc?.title };
  });

  // Notifications (outside the transaction)
  const members = await activeMembers(orgId);
  await notify(orgId, recipientsFromMembers(members), {
    type: 'motion_result',
    title: `Motion ${out.motion.motionNumber} ${out.result}`,
    body: out.explanation,
    link: `/board/motions/${motionId}`,
  }, actor.uid);
  if (out.adoptedDocId) {
    await notify(orgId, recipientsFromMembers(members), {
      type: 'signoff_requested',
      title: `Sign-off requested: ${out.docTitle}`,
      body: 'A newly adopted governance document needs your signature.',
      link: `/board/documents/${out.adoptedDocId}`,
    }, actor.uid);
  }
  return { motion: out.motion, result: out.result, explanation: out.explanation };
}
