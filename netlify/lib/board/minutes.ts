import { renderMinutesMarkdown } from '../../../src/shared/board/renderMinutes';
import { sha256Hex } from '../../../src/shared/board/hash';
import type { BoardMinutes, MinutesDraft } from '../../../src/shared/board/types';
import { boardDoc, Timestamp, touchFields, type Transaction } from './firebaseAdmin';

export function renderBoth(body: MinutesDraft) {
  return {
    bodyMarkdown: renderMinutesMarkdown(body, { public: false }),
    publicBodyMarkdown: renderMinutesMarkdown(body, { public: true }),
  };
}

/**
 * Stage writes that approve minutes (caller already read the minutes + recording + org).
 * Locks the minutes (sha256), schedules audio deletion, and marks the meeting approved.
 */
export async function stageApproveMinutes(
  tx: Transaction,
  params: {
    minutesId: string;
    minutes: BoardMinutes;
    approvedAtMeetingId: string;
    approvedByMotionId: string | null;
    audioRetentionDays: number;
    recordingExists: boolean;
    actorUid: string;
  }
) {
  const sha = await sha256Hex(params.minutes.bodyMarkdown);
  const now = Timestamp.now();
  tx.update(boardDoc('lrs_board_minutes', params.minutesId), {
    status: 'approved',
    approval: {
      approvedAt: now,
      approvedAtMeetingId: params.approvedAtMeetingId,
      approvedByMotionId: params.approvedByMotionId,
      sha256: sha,
    },
    ...touchFields(params.actorUid),
  });
  tx.update(boardDoc('lrs_board_meetings', params.minutes.meetingId), { status: 'minutes_approved', ...touchFields(params.actorUid) });
  if (params.recordingExists) {
    tx.update(boardDoc('lrs_board_recordings', params.minutes.meetingId), {
      audioDeleteAfter: Timestamp.fromMillis(now.toMillis() + params.audioRetentionDays * 86400000),
      ...touchFields(params.actorUid),
    });
  }
  return sha;
}
