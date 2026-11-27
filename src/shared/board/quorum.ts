import type { AttendanceEntry, BoardMember, QuorumRule, TimestampLike } from './types';

export function toMillis(ts?: TimestampLike | null): number | null {
  if (!ts) return null;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts === 'string') {
    const parsed = Date.parse(ts);
    return Number.isNaN(parsed) ? null : parsed;
  }
  const rec = ts as unknown as Record<string, unknown>;
  if (typeof rec.toMillis === 'function') return (rec.toMillis as () => number)();
  if (typeof rec.seconds === 'number') {
    return (rec.seconds as number) * 1000 + Math.floor(((rec.nanoseconds as number) || 0) / 1_000_000);
  }
  if (typeof rec._seconds === 'number') {
    return (rec._seconds as number) * 1000 + Math.floor(((rec._nanoseconds as number) || 0) / 1_000_000);
  }
  return null;
}

/** Number of active voting directors currently seated. */
export function seatedVotingCount(members: Array<Pick<BoardMember, 'status' | 'isVotingMember'>>): number {
  return members.filter((m) => m.status === 'active' && m.isVotingMember).length;
}

/** Minimum number of voting directors required for a quorum. */
export function quorumRequired(rule: QuorumRule, seatedVoting: number): number {
  if (seatedVoting <= 0) return 0;
  switch (rule.type) {
    case 'majority_of_seated':
      return Math.floor(seatedVoting / 2) + 1;
    case 'percent_of_seated': {
      const pct = Math.min(100, Math.max(1, rule.value ?? 51));
      return Math.max(1, Math.ceil((seatedVoting * pct) / 100));
    }
    case 'fixed_number':
      return Math.max(1, Math.min(seatedVoting, Math.floor(rule.value ?? 1)));
    default:
      return Math.floor(seatedVoting / 2) + 1;
  }
}

/**
 * Voting members present. With no `atMs`, "present now" (marked present and not departed).
 * With `atMs`, present at that instant (arrived at/before, not departed at/before).
 */
export function presentVotingMembers(attendance: AttendanceEntry[], atMs?: number): AttendanceEntry[] {
  return attendance.filter((a) => {
    if (!a.isVotingMember || a.status !== 'present') return false;
    const arrived = toMillis(a.arrivedAt);
    const departed = toMillis(a.departedAt);
    if (atMs === undefined) return departed === null;
    if (arrived !== null && arrived > atMs) return false;
    if (departed !== null && departed <= atMs) return false;
    return true;
  });
}

export interface QuorumCheckResult {
  seatedVoting: number;
  presentVoting: number;
  effectivePresent: number;
  required: number;
  met: boolean;
}

/** Evaluate quorum, optionally excluding recused directors from the count. */
export function evaluateQuorum(params: {
  rule: QuorumRule;
  seatedVoting: number;
  presentVotingCount: number;
  recusedCount?: number;
  recusedCountTowardQuorum?: boolean;
}): QuorumCheckResult {
  const { rule, seatedVoting, presentVotingCount, recusedCount = 0, recusedCountTowardQuorum = false } = params;
  const required = quorumRequired(rule, seatedVoting);
  const effectivePresent = recusedCountTowardQuorum
    ? presentVotingCount
    : Math.max(0, presentVotingCount - recusedCount);
  return {
    seatedVoting,
    presentVoting: presentVotingCount,
    effectivePresent,
    required,
    met: seatedVoting > 0 && effectivePresent >= required,
  };
}
