import { describe, expect, it } from 'vitest';
import pushForRecoveryData from '../pushForRecoveryData.json';
import hopeDealersData from '../hopeDealersData.json';

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PHONE_RE = /\b(?:\+?1[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}\b/;
const KNOWN_PHI_TOKENS = [
  /helena\s*stewart/i,
  /michael\s*hornsby/i,
  /\ba\.?j\.?\s*stoll\b/i,
  /adrean\s*gam/i,
  /kurt\s*yoder/i,
  /\bshakita\b/i,
];

describe('LRS Layer 4 public impact seed JSON zero-PHI invariant (HC-01)', () => {
  it('pushForRecoveryData.json contains zero emails, phones, recipientUid, or real client PHI', () => {
    const serialized = JSON.stringify(pushForRecoveryData);
    expect(serialized).not.toMatch(EMAIL_RE);
    expect(serialized).not.toMatch(PHONE_RE);
    expect(serialized).not.toContain('"recipientUid"');
    expect(serialized).not.toContain('"recipientEmail"');
    expect(serialized).not.toContain('"recipientPhone"');
    for (const pattern of KNOWN_PHI_TOKENS) {
      expect(serialized).not.toMatch(pattern);
    }
    expect(Array.isArray(pushForRecoveryData.residences)).toBe(true);
    expect(Array.isArray(pushForRecoveryData.services)).toBe(true);
  });

  it('hopeDealersData.json contains zero emails, phones, uids, or real community PII', () => {
    const serialized = JSON.stringify(hopeDealersData);
    expect(serialized).not.toMatch(EMAIL_RE);
    expect(serialized).not.toMatch(PHONE_RE);
    expect(serialized).not.toContain('"recorderEmail"');
    for (const pattern of KNOWN_PHI_TOKENS) {
      expect(serialized).not.toMatch(pattern);
    }
    expect(Array.isArray(hopeDealersData.walks)).toBe(true);
  });
});
