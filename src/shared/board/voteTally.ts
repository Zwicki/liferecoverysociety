import type { BoardMotion, BoardVote, GovernanceSettings } from './types';

export interface MotionTallyOutput {
  tally: { aye: number; nay: number; abstain: number; recuse: number; notVoted: number };
  result: 'passed' | 'failed' | 'no_quorum' | 'invalid';
  explanation: string;
}

/**
 * Deterministic vote tally for in-meeting motions and between-meeting written consent.
 * Only votes from `eligibleVoterUids` count; the last vote per uid wins.
 */
export function tallyMotion(
  motion: Pick<BoardMotion, 'meetingId' | 'motionType' | 'voteMethod' | 'eligibleVoterUids' | 'quorumAtOpen'>,
  votes: Array<Pick<BoardVote, 'uid' | 'vote'>>,
  rules: Pick<
    GovernanceSettings,
    'motionPassRule' | 'recusedCountTowardQuorum' | 'abstentionsCountAsPresent' | 'betweenMeetingRequiresUnanimousWrittenConsent'
  >
): MotionTallyOutput {
  const eligible = new Set(motion.eligibleVoterUids);
  const byUid = new Map<string, BoardVote['vote']>();
  for (const v of votes) if (eligible.has(v.uid)) byUid.set(v.uid, v.vote);

  let aye = 0, nay = 0, abstain = 0, recuse = 0;
  for (const c of byUid.values()) {
    if (c === 'aye') aye++;
    else if (c === 'nay') nay++;
    else if (c === 'abstain') abstain++;
    else if (c === 'recuse') recuse++;
  }
  const eligibleCount = eligible.size;
  const notVoted = Math.max(0, eligibleCount - byUid.size);
  const tally = { aye, nay, abstain, recuse, notVoted };

  if (eligibleCount === 0) {
    return { tally, result: 'invalid', explanation: 'No eligible voting directors were recorded for this motion.' };
  }

  const isWrittenConsent =
    motion.voteMethod === 'written_consent' ||
    motion.motionType === 'unanimous_written_consent' ||
    (motion.meetingId === null && rules.betweenMeetingRequiresUnanimousWrittenConsent);

  if (isWrittenConsent) {
    if (aye === eligibleCount) {
      return {
        tally,
        result: 'passed',
        explanation: `Unanimous written consent obtained: all ${eligibleCount} seated voting directors consented.`,
      };
    }
    return {
      tally,
      result: 'failed',
      explanation: `Unanimous written consent not obtained (${aye} of ${eligibleCount} consented; ${nay} nay, ${abstain} abstain, ${recuse} recused, ${notVoted} did not respond).`,
    };
  }

  // In-meeting: re-check quorum after recusals
  if (motion.quorumAtOpen) {
    const effectivePresent = rules.recusedCountTowardQuorum
      ? motion.quorumAtOpen.presentVoting
      : Math.max(0, motion.quorumAtOpen.presentVoting - recuse);
    if (!motion.quorumAtOpen.met || effectivePresent < motion.quorumAtOpen.required) {
      return {
        tally,
        result: 'no_quorum',
        explanation: `Quorum not met (${effectivePresent} counted voting directors present; ${motion.quorumAtOpen.required} required).`,
      };
    }
  }

  const nonRecused = Math.max(0, eligibleCount - recuse);
  const presentDenominator = rules.abstentionsCountAsPresent ? nonRecused : Math.max(0, nonRecused - abstain);

  if (rules.motionPassRule === 'majority_of_present_voting' || rules.motionPassRule === 'two_thirds_of_present_voting') {
    if (presentDenominator === 0) {
      return { tally, result: 'failed', explanation: 'No non-recused voting directors participated.' };
    }
    const twoThirds = rules.motionPassRule === 'two_thirds_of_present_voting';
    const needed = twoThirds ? Math.ceil((presentDenominator * 2) / 3) : Math.floor(presentDenominator / 2) + 1;
    return {
      tally,
      result: aye >= needed ? 'passed' : 'failed',
      explanation: `${aye} of ${presentDenominator} present voting directors voted Aye (needed ${needed}${twoThirds ? ', two-thirds' : ''}).`,
    };
  }

  // majority_of_votes_cast
  const cast = aye + nay;
  if (cast === 0) return { tally, result: 'failed', explanation: 'No Aye or Nay votes were cast.' };
  const needed = Math.floor(cast / 2) + 1;
  return {
    tally,
    result: aye >= needed ? 'passed' : 'failed',
    explanation: `${aye} of ${cast} votes cast were Aye (needed ${needed}; ${abstain} abstained, ${recuse} recused).`,
  };
}
