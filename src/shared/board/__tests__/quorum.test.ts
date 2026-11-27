import { describe, expect, it } from 'vitest';
import { evaluateQuorum, presentVotingMembers, quorumRequired, seatedVotingCount } from '../quorum';
import type { AttendanceEntry } from '../types';

describe('quorumRequired', () => {
  it('majority of seated', () => {
    expect(quorumRequired({ type: 'majority_of_seated' }, 5)).toBe(3);
    expect(quorumRequired({ type: 'majority_of_seated' }, 6)).toBe(4);
    expect(quorumRequired({ type: 'majority_of_seated' }, 7)).toBe(4);
    expect(quorumRequired({ type: 'majority_of_seated' }, 0)).toBe(0);
  });
  it('percent of seated rounds up', () => {
    expect(quorumRequired({ type: 'percent_of_seated', value: 40 }, 7)).toBe(3);
  });
  it('fixed number is capped by seated', () => {
    expect(quorumRequired({ type: 'fixed_number', value: 4 }, 3)).toBe(3);
    expect(quorumRequired({ type: 'fixed_number', value: 4 }, 9)).toBe(4);
  });
});

describe('seatedVotingCount', () => {
  it('counts only active voting members', () => {
    expect(
      seatedVotingCount([
        { status: 'active', isVotingMember: true },
        { status: 'active', isVotingMember: false },
        { status: 'inactive', isVotingMember: true },
        { status: 'active', isVotingMember: true },
      ])
    ).toBe(2);
  });
});

describe('presentVotingMembers', () => {
  const att: AttendanceEntry[] = [
    { uid: 'a', name: 'A', isVotingMember: true, status: 'present', arrivedAt: '2026-01-01T18:00:00Z' },
    { uid: 'b', name: 'B', isVotingMember: true, status: 'present', arrivedAt: '2026-01-01T18:00:00Z', departedAt: '2026-01-01T19:00:00Z' },
    { uid: 'c', name: 'C', isVotingMember: false, status: 'present' },
    { uid: 'd', name: 'D', isVotingMember: true, status: 'absent' },
    { uid: 'e', name: 'E', isVotingMember: true, status: 'present', arrivedAt: '2026-01-01T18:30:00Z' },
  ];
  it('currently present excludes departed', () => {
    expect(presentVotingMembers(att).map((a) => a.uid)).toEqual(['a', 'e']);
  });
  it('present at a moment respects arrival and departure', () => {
    expect(presentVotingMembers(att, Date.parse('2026-01-01T18:15:00Z')).map((a) => a.uid)).toEqual(['a', 'b']);
    expect(presentVotingMembers(att, Date.parse('2026-01-01T19:30:00Z')).map((a) => a.uid)).toEqual(['a', 'e']);
  });
});

describe('evaluateQuorum', () => {
  it('5 seated, 2 present => no quorum; 3 present => quorum', () => {
    expect(evaluateQuorum({ rule: { type: 'majority_of_seated' }, seatedVoting: 5, presentVotingCount: 2 }).met).toBe(false);
    expect(evaluateQuorum({ rule: { type: 'majority_of_seated' }, seatedVoting: 5, presentVotingCount: 3 }).met).toBe(true);
  });
  it('recused do not count by default', () => {
    const r = evaluateQuorum({ rule: { type: 'majority_of_seated' }, seatedVoting: 5, presentVotingCount: 3, recusedCount: 1 });
    expect(r.effectivePresent).toBe(2);
    expect(r.met).toBe(false);
  });
  it('recused count when configured', () => {
    const r = evaluateQuorum({
      rule: { type: 'majority_of_seated' },
      seatedVoting: 5,
      presentVotingCount: 3,
      recusedCount: 1,
      recusedCountTowardQuorum: true,
    });
    expect(r.met).toBe(true);
  });
});
