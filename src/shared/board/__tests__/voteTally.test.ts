import { describe, expect, it } from 'vitest';
import { tallyMotion } from '../voteTally';
import { DEFAULT_GOVERNANCE_SETTINGS } from '../constants';
import type { VoteChoice } from '../constants';

const rules = { ...DEFAULT_GOVERNANCE_SETTINGS };
const five = ['u1', 'u2', 'u3', 'u4', 'u5'];
const votes = (choices: VoteChoice[]) => choices.map((vote, i) => ({ uid: five[i], vote }));
const inMeeting = {
  meetingId: 'm1',
  motionType: 'main' as const,
  voteMethod: 'roll_call' as const,
  eligibleVoterUids: five,
  quorumAtOpen: { presentVoting: 5, required: 3, met: true },
};

describe('majority_of_present_voting (default)', () => {
  it('3 aye / 1 nay / 1 abstain passes', () => {
    expect(tallyMotion(inMeeting, votes(['aye', 'aye', 'aye', 'nay', 'abstain']), rules).result).toBe('passed');
  });
  it('2 aye / 1 nay / 2 abstain fails (needed 3)', () => {
    const r = tallyMotion(inMeeting, votes(['aye', 'aye', 'nay', 'abstain', 'abstain']), rules);
    expect(r.result).toBe('failed');
    expect(r.explanation).toContain('needed 3');
  });
  it('recusals that break quorum => no_quorum', () => {
    const m = { ...inMeeting, eligibleVoterUids: five.slice(0, 3), quorumAtOpen: { presentVoting: 3, required: 3, met: true } };
    const r = tallyMotion(m, [{ uid: 'u1', vote: 'aye' }, { uid: 'u2', vote: 'aye' }, { uid: 'u3', vote: 'recuse' }], rules);
    expect(r.result).toBe('no_quorum');
  });
  it('ignores votes from non-eligible voters and uses last vote per uid', () => {
    const r = tallyMotion(
      inMeeting,
      [
        { uid: 'u1', vote: 'nay' },
        { uid: 'u1', vote: 'aye' },
        { uid: 'u2', vote: 'aye' },
        { uid: 'u3', vote: 'aye' },
        { uid: 'intruder', vote: 'nay' },
      ],
      rules
    );
    expect(r.tally).toEqual({ aye: 3, nay: 0, abstain: 0, recuse: 0, notVoted: 2 });
    expect(r.result).toBe('passed');
  });
});

describe('majority_of_votes_cast', () => {
  const r2 = { ...rules, motionPassRule: 'majority_of_votes_cast' as const };
  it('2 aye / 1 nay / 2 abstain passes', () => {
    expect(tallyMotion(inMeeting, votes(['aye', 'aye', 'nay', 'abstain', 'abstain']), r2).result).toBe('passed');
  });
  it('tie fails', () => {
    expect(tallyMotion(inMeeting, votes(['aye', 'aye', 'nay', 'nay', 'abstain']), r2).result).toBe('failed');
  });
});

describe('two_thirds_of_present_voting', () => {
  const r3 = { ...rules, motionPassRule: 'two_thirds_of_present_voting' as const };
  it('4 of 5 passes, 3 of 5 fails', () => {
    expect(tallyMotion(inMeeting, votes(['aye', 'aye', 'aye', 'aye', 'nay']), r3).result).toBe('passed');
    expect(tallyMotion(inMeeting, votes(['aye', 'aye', 'aye', 'nay', 'nay']), r3).result).toBe('failed');
  });
});

describe('unanimous written consent', () => {
  const wc = {
    meetingId: null,
    motionType: 'unanimous_written_consent' as const,
    voteMethod: 'written_consent' as const,
    eligibleVoterUids: five,
  };
  it('all aye passes', () => {
    expect(tallyMotion(wc, votes(['aye', 'aye', 'aye', 'aye', 'aye']), rules).result).toBe('passed');
  });
  it('one non-response fails', () => {
    const r = tallyMotion(wc, votes(['aye', 'aye', 'aye', 'aye']), rules);
    expect(r.result).toBe('failed');
    expect(r.explanation).toContain('not obtained');
  });
  it('a recusal fails', () => {
    expect(tallyMotion(wc, votes(['aye', 'aye', 'aye', 'aye', 'recuse']), rules).result).toBe('failed');
  });
});

describe('edge cases', () => {
  it('no eligible voters is invalid', () => {
    expect(tallyMotion({ ...inMeeting, eligibleVoterUids: [] }, [], rules).result).toBe('invalid');
  });
});
