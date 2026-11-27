import type { Config } from '@netlify/functions';
import { toMillis } from '../../src/shared/board/quorum';
import type { BoardDocument, BoardMinutes, BoardMotion, BoardOrganization, BoardRecording, BoardVote } from '../../src/shared/board/types';
import { OFFICER_ROLES } from '../../src/shared/board/constants';
import { openAudit, SYSTEM_ACTOR } from '../lib/board/audit';
import { governanceOf } from '../lib/board/common';
import { boardBucket, boardCollection, boardDoc, runBoardTransaction, Timestamp } from '../lib/board/firebaseAdmin';
import { closeMotion } from '../lib/board/motions';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';

const DAY = 86400000;

async function logSystem(orgId: string, action: string, targetCollection: string, targetId: string, summary: string) {
  await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, SYSTEM_ACTOR);
    await audit.log({ action, targetCollection, targetId, summary });
    audit.flush();
  });
}

/**
 * Daily maintenance (Netlify scheduled function):
 *  1. Delete expired meeting audio (respecting org/meeting legal hold)
 *  2. Policy review reminders
 *  3. Minutes review reminders
 *  4. Written-consent closing reminders + automatic close at deadline
 *  5. Expire stale invitations
 */
export default async (): Promise<Response> => {
  const report: Record<string, number> = { audioDeleted: 0, policyReminders: 0, minutesReminders: 0, consentReminders: 0, consentsClosed: 0, invitesExpired: 0, errors: 0 };
  const orgCache = new Map<string, BoardOrganization | null>();
  const getOrgCached = async (id: string) => {
    if (!orgCache.has(id)) {
      const s = await boardDoc('lrs_board_organizations', id).get();
      orgCache.set(id, s.exists ? (s.data() as BoardOrganization) : null);
    }
    return orgCache.get(id)!;
  };
  const now = Date.now();

  // 1. Audio deletion
  try {
    const due = await boardCollection('lrs_board_recordings').where('audioDeleteAfter', '<=', Timestamp.fromMillis(now)).get();
    for (const d of due.docs) {
      try {
        const rec = d.data() as BoardRecording;
        if (rec.status === 'audio_deleted') continue;
        const org = await getOrgCached(rec.organizationId);
        const meeting = await boardDoc('lrs_board_meetings', rec.meetingId).get();
        if (org?.legalHold || meeting.get('legalHold') === true) continue;
        for (const run of rec.runs || []) {
          if (run.storagePath) await boardBucket().file(run.storagePath).delete({ ignoreNotFound: true });
        }
        await d.ref.update({ status: 'audio_deleted', audioDeletedAt: Timestamp.now(), updatedAt: Timestamp.now(), updatedBy: 'system' });
        await logSystem(rec.organizationId, 'audio.delete', 'lrs_board_recordings', d.id, `Raw meeting audio deleted per retention policy (${(rec.runs || []).length} file(s)).`);
        report.audioDeleted++;
      } catch (err) {
        report.errors++;
        console.error('[board] audio deletion failed:', err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    report.errors++;
    console.error('[board] audio query failed:', err instanceof Error ? err.message : err);
  }

  // 2. Policy review reminders (due within 30 days; at most every 14 days)
  try {
    const soon = new Date(now + 30 * DAY).toISOString().slice(0, 10);
    const docs = await boardCollection('lrs_board_documents').where('nextReviewDue', '<=', soon).get();
    const byOrg = new Map<string, Array<{ id: string; d: BoardDocument }>>();
    for (const s of docs.docs) {
      const d = s.data() as BoardDocument;
      if (d.status === 'retired' || !d.nextReviewDue) continue;
      if ((toMillis(d.lastReviewReminderAt) || 0) > now - 14 * DAY) continue;
      byOrg.set(d.organizationId, [...(byOrg.get(d.organizationId) || []), { id: s.id, d }]);
    }
    for (const [orgId, list] of byOrg) {
      const officers = (await activeMembers(orgId)).filter((m) => OFFICER_ROLES.includes(m.role));
      for (const { id, d } of list) {
        await notify(orgId, recipientsFromMembers(officers), {
          type: 'policy_review_due',
          title: `Policy review ${d.nextReviewDue! < new Date(now).toISOString().slice(0, 10) ? 'OVERDUE' : 'due'}: ${d.title}`,
          body: `Scheduled review date: ${d.nextReviewDue}.`,
          link: `/board/documents/${id}`,
        });
        await boardDoc('lrs_board_documents', id).update({ lastReviewReminderAt: Timestamp.now() });
        report.policyReminders++;
      }
    }
  } catch (err) {
    report.errors++;
    console.error('[board] policy reminders failed:', err instanceof Error ? err.message : err);
  }

  // 3. Minutes review reminders (2 days before deadline, once)
  try {
    const mins = await boardCollection('lrs_board_minutes').where('status', '==', 'distributed').get();
    for (const s of mins.docs) {
      const m = s.data() as BoardMinutes & { reviewReminderSentAt?: unknown };
      const deadline = toMillis(m.reviewDeadline);
      if (!deadline || m.reviewReminderSentAt || deadline - now > 2 * DAY || deadline < now) continue;
      const members = (await activeMembers(m.organizationId)).filter((x) => m.distributedTo.includes(x.uid));
      await notify(m.organizationId, recipientsFromMembers(members), {
        type: 'minutes_review_reminder',
        title: `Reminder: review draft minutes — ${m.body.header.meetingTitle}`,
        body: `Comments are due ${new Date(deadline).toLocaleDateString('en-US')}.`,
        link: `/board/meetings/${m.meetingId}/minutes`,
      });
      await s.ref.update({ reviewReminderSentAt: Timestamp.now() });
      report.minutesReminders++;
    }
  } catch (err) {
    report.errors++;
    console.error('[board] minutes reminders failed:', err instanceof Error ? err.message : err);
  }

  // 4. Written consent reminders + automatic close
  try {
    const open = await boardCollection('lrs_board_motions').where('status', '==', 'open').get();
    for (const s of open.docs) {
      const m = s.data() as BoardMotion;
      const closes = toMillis(m.closesAt);
      if (!closes) continue;
      try {
        if (closes <= now) {
          const org = await getOrgCached(m.organizationId);
          await closeMotion({ orgId: m.organizationId, motionId: s.id, actor: SYSTEM_ACTOR, governance: governanceOf(org) });
          report.consentsClosed++;
        } else if (closes - now <= DAY && !m.closingReminderSentAt) {
          const votes = await boardCollection('lrs_board_votes').where('organizationId', '==', m.organizationId).where('motionId', '==', s.id).get();
          const voted = new Set(votes.docs.map((v) => (v.data() as BoardVote).uid));
          const pending = (await activeMembers(m.organizationId)).filter((x) => m.eligibleVoterUids.includes(x.uid) && !voted.has(x.uid));
          await notify(m.organizationId, recipientsFromMembers(pending), {
            type: 'vote_closing_soon',
            title: `Voting closes within 24 hours: motion ${m.motionNumber}`,
            body: 'Your response has not been recorded yet.',
            link: `/board/vote/${s.id}`,
          });
          await s.ref.update({ closingReminderSentAt: Timestamp.now() });
          report.consentReminders++;
        }
      } catch (err) {
        report.errors++;
        console.error('[board] motion maintenance failed:', err instanceof Error ? err.message : err);
      }
    }
  } catch (err) {
    report.errors++;
    console.error('[board] motion query failed:', err instanceof Error ? err.message : err);
  }

  // 5. Expire invites
  try {
    const stale = await boardCollection('lrs_board_invites').where('status', '==', 'pending').get();
    for (const s of stale.docs) {
      if ((toMillis(s.get('expiresAt')) || Infinity) < now) {
        await s.ref.update({ status: 'revoked', expiredAutomatically: true, updatedAt: Timestamp.now(), updatedBy: 'system' });
        report.invitesExpired++;
      }
    }
  } catch (err) {
    report.errors++;
    console.error('[board] invite expiry failed:', err instanceof Error ? err.message : err);
  }

  console.log('[board] maintenance report', JSON.stringify(report));
  return new Response(JSON.stringify(report), { status: 200 });
};

export const config: Config = { schedule: '@daily' };
