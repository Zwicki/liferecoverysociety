import { evaluateQuorum, presentVotingMembers, seatedVotingCount } from '../../../src/shared/board/quorum';
import type { AttendanceEntry, BoardMember, GovernanceSettings } from '../../../src/shared/board/types';
import { boardCollection } from './firebaseAdmin';

/** Load active members and compute live quorum for a meeting's attendance. */
export async function computeMeetingQuorum(orgId: string, attendance: AttendanceEntry[], governance: GovernanceSettings, atMs?: number) {
  const snap = await boardCollection('lrs_board_members').where('organizationId', '==', orgId).where('status', '==', 'active').get();
  const members = snap.docs.map((d) => d.data() as BoardMember);
  const seated = seatedVotingCount(members);
  const present = presentVotingMembers(attendance, atMs);
  const q = evaluateQuorum({ rule: governance.quorumRule, seatedVoting: seated, presentVotingCount: present.length });
  return { members, seated, present, quorum: q };
}
