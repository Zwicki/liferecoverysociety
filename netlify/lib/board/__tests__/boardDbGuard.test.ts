import { describe, expect, it } from 'vitest';
import { assertBoardCollectionName } from '../firebaseAdmin';

describe('Layer 4 privacy guard', () => {
  it('allows lrs_board_* collections', () => {
    expect(() => assertBoardCollectionName('lrs_board_members')).not.toThrow();
    expect(() => assertBoardCollectionName('lrs_board_audit_log')).not.toThrow();
  });
  it.each([
    'clients',
    'sessions',
    'assessments',
    'rviSnapshots',
    'outcomeEvents',
    'drugCourtComplianceSummaries',
    'progressPathUsers',
    'user_recovery_data',
    'hope_dealers_walks',
    'users',
    'lrs_board_members/x/y',
    'LRS_BOARD_MEMBERS',
  ])('blocks %s', (name) => {
    expect(() => assertBoardCollectionName(name)).toThrow(/Privacy guard/);
  });
});
