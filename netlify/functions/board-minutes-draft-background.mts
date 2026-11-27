import { assertDocId, assertOrgId } from '../../src/shared/board/validate';
import { toMillis } from '../../src/shared/board/quorum';
import type {
  BoardAgendaItem,
  BoardMeeting,
  BoardMinutes,
  BoardMotion,
  BoardRecording,
  BoardTranscript,
  BoardTranscriptPart,
  BoardVote,
  MinutesDraft,
  MinutesFlag,
  SensitiveTermEntry,
  TranscriptSegment,
} from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg } from '../lib/board/common';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { fastModel, generateJson, geminiConfigured, minutesModel } from '../lib/board/gemini';
import { getClientMeta } from '../lib/board/http';
import { renderBoth } from '../lib/board/minutes';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';
import {
  MINUTES_SCHEMA,
  MINUTES_SYSTEM,
  MOTIONS_SCHEMA,
  MOTIONS_SYSTEM,
  normalizeFlags,
  normalizeMinutesDraft,
  normalizeMotionSuggestions,
  PROMPT_VERSIONS,
  QA_SCHEMA,
  QA_SYSTEM,
  type RawFlag,
} from '../lib/board/prompts';
import { redactText } from '../lib/board/redaction';

const iso = (ts: unknown): string | null => {
  const ms = toMillis(ts as never);
  return ms === null ? null : new Date(ms).toISOString();
};

function flagId(f: RawFlag, i: number): string {
  return `${f.type}-${i}-${Math.abs(
    [...(f.message + f.sourceSegmentIds.join(','))].reduce((h, c) => ((h << 5) - h + c.charCodeAt(0)) | 0, 0)
  ).toString(36)}`;
}

/**
 * Netlify BACKGROUND function (15 min). POST /.netlify/functions/board-minutes-draft-background
 * Body: { organizationId, meetingId }. Authorization: Bearer <Firebase ID token>.
 * Refuses unless the transcript is `redaction_approved`. Gemini sees ONLY redacted text + official records.
 */
export default async (req: Request): Promise<void> => {
  let orgId = '';
  let meetingId = '';
  let actorUid = 'system';
  try {
    const body = (await req.json()) as Record<string, unknown>;
    orgId = assertOrgId(body.organizationId);
    meetingId = assertDocId(body.meetingId, 'meetingId');
    const ctx = await requireBoardAuth(req, orgId, { roles: OFFICERS });
    actorUid = ctx.uid;
    const meta = await getClientMeta(req);
    const org = await getOrg(orgId);
    if (org.ai?.enabled === false) throw new Error('AI drafting is turned off in board settings.');
    if (!geminiConfigured()) throw new Error('AI drafting is not configured yet (GEMINI_API_KEY missing).');

    // ---- 1. Load official records + redacted transcript ONLY ----
    const [meetingSnap, tSnap, recSnap, termsSnap, agendaSnap, partsSnap, motionsSnap] = await Promise.all([
      boardDoc('lrs_board_meetings', meetingId).get(),
      boardDoc('lrs_board_transcripts', meetingId).get(),
      boardDoc('lrs_board_recordings', meetingId).get(),
      boardDoc('lrs_board_sensitive_terms', orgId).get(),
      boardCollection('lrs_board_agenda_items').where('organizationId', '==', orgId).where('meetingId', '==', meetingId).get(),
      boardCollection('lrs_board_transcript_parts').where('organizationId', '==', orgId).where('meetingId', '==', meetingId).get(),
      boardCollection('lrs_board_motions').where('organizationId', '==', orgId).where('meetingId', '==', meetingId).get(),
    ]);
    if (!meetingSnap.exists || meetingSnap.get('organizationId') !== orgId) throw new Error('Meeting not found.');
    const meeting = meetingSnap.data() as BoardMeeting;
    const transcript = tSnap.exists ? (tSnap.data() as BoardTranscript) : null;
    if (!transcript || transcript.status !== 'redaction_approved') throw new Error('The redacted transcript must be reviewed and approved before AI drafting.');
    const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];
    const recording = recSnap.exists ? (recSnap.data() as BoardRecording) : null;

    const agenda = agendaSnap.docs.map((d) => ({ id: d.id, ...(d.data() as BoardAgendaItem) })).sort((a, b) => a.order - b.order);
    // Defense in depth: re-run deterministic redaction before AI
    const segments: TranscriptSegment[] = partsSnap.docs
      .map((d) => d.data() as BoardTranscriptPart)
      .filter((p) => p.kind === 'redacted')
      .sort((a, b) => a.partIndex - b.partIndex)
      .flatMap((p) => p.segments)
      .map((s) => ({ ...s, text: redactText(s.text, terms).text }));

    const motions = motionsSnap.docs.map((d) => ({ id: d.id, ...(d.data() as BoardMotion) }));
    const votesByMotion = new Map<string, BoardVote[]>();
    for (const m of motions) {
      const v = await boardCollection('lrs_board_votes').where('organizationId', '==', orgId).where('motionId', '==', m.id).get();
      votesByMotion.set(m.id, v.docs.map((d) => d.data() as BoardVote));
    }

    // Written consent actions since the previous meeting
    const prevMeetings = await boardCollection('lrs_board_meetings').where('organizationId', '==', orgId).where('scheduledStart', '<', meeting.scheduledStart).orderBy('scheduledStart', 'desc').limit(1).get();
    const sinceMs = prevMeetings.empty ? 0 : toMillis(prevMeetings.docs[0].get('scheduledStart')) || 0;
    const wcSnap = await boardCollection('lrs_board_motions').where('organizationId', '==', orgId).where('motionType', '==', 'unanimous_written_consent').get();
    const meetingStartMs = toMillis(meeting.scheduledStart) || Date.now();
    const writtenConsent = wcSnap.docs
      .map((d) => d.data() as BoardMotion)
      .filter((m) => m.status === 'closed' && (toMillis(m.closedAt) || 0) > sinceMs && (toMillis(m.closedAt) || 0) <= meetingStartMs)
      .map((m) => ({ motionNumber: m.motionNumber, text: m.text, result: m.result || 'unknown', closedAt: (iso(m.closedAt) || '').slice(0, 10) }));

    const dateStr = (iso(meeting.calledToOrderAt) || iso(meeting.scheduledStart) || '').slice(0, 10);
    const fallbackHeader: MinutesDraft['header'] = {
      organizationName: org.name,
      meetingTitle: meeting.title,
      meetingType: meeting.meetingType,
      date: dateStr,
      location: meeting.isVirtual ? `${meeting.location || ''}${meeting.location ? ' / ' : ''}Virtual` : meeting.location || null,
    };
    const presiding = meeting.attendance.find((a) => a.uid === meeting.presidingUid);
    const input = {
      organization: { name: org.name, state: org.state },
      meeting: { id: meetingId, title: meeting.title, meetingType: meeting.meetingType, scheduledStart: iso(meeting.scheduledStart), calledToOrderAt: iso(meeting.calledToOrderAt), adjournedAt: iso(meeting.adjournedAt), location: fallbackHeader.location, isVirtual: meeting.isVirtual },
      presiding: presiding ? { uid: presiding.uid, name: presiding.name } : null,
      attendance: meeting.attendance.map((a) => ({ uid: a.uid, name: a.name, isVotingMember: a.isVotingMember, status: a.status, arrivedAt: iso(a.arrivedAt), departedAt: iso(a.departedAt) })),
      guests: (meeting.guests || []).map((g) => `${g.name}${g.affiliation ? ` (${g.affiliation})` : ''}`),
      quorum: { seatedVotingCount: meeting.seatedVotingCount, required: meeting.quorumSnapshot?.required ?? meeting.quorumRequired, presentVotingAtCallToOrder: meeting.quorumSnapshot?.presentVoting ?? null, met: meeting.quorumSnapshot?.met ?? null },
      agenda: agenda.map((a) => ({ id: a.id, order: a.order, title: a.title, itemType: a.itemType, isClosedSession: a.isClosedSession })),
      closedSessionGaps: (recording?.closedSessionGaps || []).map((g) => ({ agendaItemId: g.agendaItemId || null, startedAt: iso(g.startedAt), endedAt: iso(g.endedAt) })),
      inAppMotions: motions.filter((m) => m.status === 'closed').map((m) => ({ id: m.id, text: m.text, movedByName: m.movedByName || null, secondedByName: m.secondedByName || null, result: m.result, tally: m.tally })),
      writtenConsentActionsSinceLastMeeting: writtenConsent,
      transcript: segments.map((s) => ({ id: s.id, speakerName: s.speakerName || `Speaker ${s.runIndex}:${s.speakerLabel}`, startMs: s.startMs, text: s.text, lowConfidence: s.lowConfidence })),
    };
    const userPayload = `Meeting data (JSON):\n${JSON.stringify(input)}`;

    // ---- 2. Gemini A (minutes) + B (motions) ----
    const [a, b] = await Promise.all([
      generateJson({ model: minutesModel(), system: MINUTES_SYSTEM, user: userPayload, schema: MINUTES_SCHEMA, validate: (raw) => normalizeMinutesDraft(raw, fallbackHeader) }),
      generateJson({ model: fastModel(), system: MOTIONS_SYSTEM, user: userPayload, schema: MOTIONS_SCHEMA, validate: normalizeMotionSuggestions }),
    ]);
    const draft = a.data;

    // Official records are authoritative: override attendance & quorum with in-app data
    const byStatus = (s: string) => meeting.attendance.filter((x) => x.status === s).map((x) => x.name);
    draft.attendance = {
      present: byStatus('present'),
      absent: byStatus('absent'),
      excused: byStatus('excused'),
      guests: input.guests,
      lateArrivalsAndDepartures: meeting.attendance
        .filter((x) => x.departedAt || (x.arrivedAt && meeting.calledToOrderAt && (toMillis(x.arrivedAt) || 0) > (toMillis(meeting.calledToOrderAt) || 0)))
        .map((x) => `${x.name}${x.arrivedAt && (toMillis(x.arrivedAt) || 0) > (toMillis(meeting.calledToOrderAt) || 0) ? ` arrived ${new Date(toMillis(x.arrivedAt)!).toLocaleTimeString('en-US', { timeZone: org.timezone, hour: 'numeric', minute: '2-digit' })}` : ''}${x.departedAt ? ` departed ${new Date(toMillis(x.departedAt)!).toLocaleTimeString('en-US', { timeZone: org.timezone, hour: 'numeric', minute: '2-digit' })}` : ''}`),
    };
    if (meeting.quorumSnapshot) {
      draft.quorum = {
        required: meeting.quorumSnapshot.required,
        present: meeting.quorumSnapshot.presentVoting,
        met: meeting.quorumSnapshot.met,
        statement: meeting.quorumSnapshot.met
          ? `A quorum was present (${meeting.quorumSnapshot.presentVoting} of ${meeting.seatedVotingCount} voting directors; ${meeting.quorumSnapshot.required} required).`
          : `A quorum was NOT present at call to order (${meeting.quorumSnapshot.presentVoting} of ${meeting.seatedVotingCount} voting directors; ${meeting.quorumSnapshot.required} required).`,
      };
    }
    draft.writtenConsentActions = writtenConsent;
    if (presiding && !draft.callToOrder.presidingName) draft.callToOrder.presidingName = presiding.name;

    // ---- 3. Deterministic code checks ----
    const codeFlags: RawFlag[] = [];
    if (!meeting.quorumSnapshot || !meeting.quorumSnapshot.met) {
      codeFlags.push({ type: 'quorum_not_confirmed', severity: 'blocker', message: 'The official record does not show a quorum at call to order. Business conducted without a quorum may be invalid.', sourceSegmentIds: [], minutesPath: 'quorum', suggestedFix: 'Confirm attendance records, or note that no binding action was taken.' });
    }
    for (const m of motions.filter((x) => x.status === 'closed')) {
      const opened = toMillis(m.openedAt) || 0;
      for (const v of votesByMotion.get(m.id) || []) {
        const att = meeting.attendance.find((x) => x.uid === v.uid);
        const departed = toMillis(att?.departedAt);
        if (departed !== null && departed < opened) {
          codeFlags.push({ type: 'member_departed_before_vote', severity: 'blocker', message: `${v.memberName} is recorded as departing before motion ${m.motionNumber} opened but has a vote recorded.`, sourceSegmentIds: [], minutesPath: null, suggestedFix: 'Correct the attendance record or the vote record.' });
        }
      }
      const matched = draft.motions.find((dm) => dm.inAppMotionId === m.id);
      if (matched?.counts && m.tally && (matched.counts.aye !== m.tally.aye || matched.counts.nay !== m.tally.nay)) {
        codeFlags.push({ type: 'vote_count_mismatch_with_app', severity: 'blocker', message: `Vote counts for motion ${m.motionNumber} in the draft (${matched.counts.aye}-${matched.counts.nay}) differ from the official vote record (${m.tally.aye}-${m.tally.nay}).`, sourceSegmentIds: matched.sourceSegmentIds, minutesPath: null, suggestedFix: 'Use the official vote record counts.' });
      }
    }
    const lowIds = new Set(segments.filter((s) => s.lowConfidence).map((s) => s.id));
    const cited = new Set([...draft.sections.flatMap((s) => s.sourceSegmentIds), ...draft.motions.flatMap((m) => m.sourceSegmentIds), ...draft.actionItems.flatMap((x) => x.sourceSegmentIds)]);
    const lowCited = [...cited].filter((id) => lowIds.has(id));
    if (lowCited.length) codeFlags.push({ type: 'low_confidence_segment', severity: 'warning', message: `${lowCited.length} statement(s) in the draft rely on transcript passages the transcription engine was unsure about.`, sourceSegmentIds: lowCited.slice(0, 25), minutesPath: null, suggestedFix: 'Listen to these passages and correct the minutes if needed.' });
    const unmapped = segments.filter((s) => !s.speakerName).length;
    if (unmapped) codeFlags.push({ type: 'unidentified_speaker', severity: 'warning', message: `${unmapped} transcript segment(s) have no identified speaker, so movers/seconders may be wrong.`, sourceSegmentIds: [], minutesPath: null, suggestedFix: 'Map speakers on the transcript page and regenerate, or verify names manually.' });
    const addressed = new Set(draft.sections.map((s) => s.agendaItemId));
    for (const item of agenda.filter((x) => !x.isClosedSession && !['call_to_order', 'adjournment', 'approval_of_minutes'].includes(x.itemType))) {
      if (!addressed.has(item.id)) codeFlags.push({ type: 'agenda_item_not_addressed', severity: 'warning', message: `Agenda item "${item.title}" does not appear in the draft.`, sourceSegmentIds: [], minutesPath: 'sections', suggestedFix: 'Add a section or note that the item was deferred.' });
    }
    draft.actionItems.forEach((x, i) => {
      if (!x.ownerName) codeFlags.push({ type: 'action_item_missing_owner', severity: 'warning', message: `Action item "${x.description.slice(0, 80)}" has no owner.`, sourceSegmentIds: x.sourceSegmentIds, minutesPath: `actionItems[${i}].ownerName`, suggestedFix: 'Assign an owner.' });
    });
    draft.motions.forEach((m, i) => {
      if (!m.movedBy) codeFlags.push({ type: 'missing_mover', severity: 'warning', message: `No mover recorded for: "${m.text.slice(0, 80)}".`, sourceSegmentIds: m.sourceSegmentIds, minutesPath: `motions[${i}].movedBy`, suggestedFix: 'Identify who made the motion.' });
      if (!m.secondedBy && m.result === 'passed') codeFlags.push({ type: 'missing_second', severity: 'warning', message: `No second recorded for a motion that passed: "${m.text.slice(0, 80)}".`, sourceSegmentIds: m.sourceSegmentIds, minutesPath: `motions[${i}].secondedBy`, suggestedFix: 'Identify the seconder, or note that no second was required.' });
    });

    // ---- 4. Gemini C (QA) ----
    const draftFlags = normalizeFlags(draft.flags);
    let qaFlags: RawFlag[] = [];
    try {
      const qa = await generateJson({ model: fastModel(), system: QA_SYSTEM, user: JSON.stringify({ draft: { ...draft, flags: undefined }, existingFlags: [...codeFlags, ...draftFlags].map((f) => ({ type: f.type, message: f.message })), ...input }), schema: QA_SCHEMA, validate: (raw) => normalizeFlags((raw as { flags?: unknown })?.flags) });
      qaFlags = qa.data;
    } catch {
      qaFlags = [{ type: 'procedural_irregularity', severity: 'info', message: 'The automated quality review could not run; review the draft carefully.', sourceSegmentIds: [], minutesPath: null, suggestedFix: null }];
    }
    const seen = new Set<string>();
    const merged: MinutesFlag[] = [];
    [...codeFlags.map((f) => ({ f, origin: 'code' as const })), ...[...draftFlags, ...qaFlags].map((f) => ({ f, origin: 'ai' as const }))].forEach(({ f, origin }, i) => {
      const key = `${f.type}|${f.sourceSegmentIds.slice().sort().join(',')}|${f.minutesPath || ''}`;
      if (seen.has(key)) return;
      seen.add(key);
      merged.push({ id: flagId(f, i), ...f, origin, resolved: false });
    });
    delete draft.flags;

    // ---- 5. Save new minutes version ----
    const { bodyMarkdown, publicBodyMarkdown } = renderBoth(draft);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actorFromContext(ctx, meta));
      const existing = await tx.get(boardCollection('lrs_board_minutes').where('organizationId', '==', orgId).where('meetingId', '==', meetingId));
      const versions = existing.docs.map((d) => d.data() as BoardMinutes);
      if (versions.some((v) => ['distributed', 'pending_approval', 'approved'].includes(v.status))) {
        throw new Error('Minutes for this meeting are already out for review; edit them instead of regenerating.');
      }
      const versionNumber = versions.reduce((mx, v) => Math.max(mx, v.versionNumber), 0) + 1;
      const ref = boardCollection('lrs_board_minutes').doc();
      for (const d of existing.docs) if (['ai_draft', 'in_review'].includes(d.get('status'))) tx.update(d.ref, { status: 'superseded', ...touchFields(ctx.uid) });
      tx.create(ref, {
        ...newAuditFields(orgId, ctx.uid),
        meetingId,
        versionNumber,
        status: 'ai_draft',
        body: draft,
        bodyMarkdown,
        publicBodyMarkdown,
        flags: merged,
        motionSuggestions: b.data,
        ai: {
          model: `${a.model} + ${b.model}`,
          promptVersion: `${PROMPT_VERSIONS.minutes}/${PROMPT_VERSIONS.motions}/${PROMPT_VERSIONS.qa}`,
          generatedAt: Timestamp.now(),
          inputTokens: (a.inputTokens || 0) + (b.inputTokens || 0),
          outputTokens: (a.outputTokens || 0) + (b.outputTokens || 0),
        },
        distributedTo: [],
        isPublished: false,
      });
      tx.update(boardDoc('lrs_board_meetings', meetingId), { status: 'minutes_draft', currentMinutesId: ref.id, ...touchFields(ctx.uid) });
      await audit.log({ action: 'minutes.ai_draft', targetCollection: 'lrs_board_minutes', targetId: ref.id, summary: `AI draft v${versionNumber} created with ${merged.length} flag(s) (${merged.filter((f) => f.severity === 'blocker').length} blocker).` });
      audit.flush();
    });

    const officers = (await activeMembers(orgId)).filter((m) => OFFICERS.includes(m.role));
    await notify(orgId, recipientsFromMembers(officers), { type: 'ai_draft_ready', title: `AI draft minutes ready: ${meeting.title}`, body: `${merged.length} item(s) flagged for review.`, link: `/board/meetings/${meetingId}/minutes` }, ctx.uid);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI drafting failed.';
    console.error('[board] minutes draft failed:', message);
    if (orgId && meetingId) {
      try {
        await boardDoc('lrs_board_meetings', meetingId).update({ aiDraftError: message.slice(0, 300), aiDraftErrorAt: Timestamp.now() });
        const officers = (await activeMembers(orgId)).filter((m) => OFFICERS.includes(m.role));
        await notify(orgId, recipientsFromMembers(officers), { type: 'ai_draft_ready', title: 'AI draft failed', body: 'The AI could not draft these minutes. You can write them manually.', link: `/board/meetings/${meetingId}/minutes` }, actorUid);
      } catch {
        /* ignore */
      }
    }
  }
};
