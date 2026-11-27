import { describe, expect, it } from 'vitest';
import { AUDIT_GENESIS, computeAuditEntryHash, verifyAuditChain } from '../audit';
import type { BoardAuditEntry } from '../types';

async function buildChain(n: number) {
  const entries: Array<Omit<BoardAuditEntry, 'at' | 'id'>> = [];
  let prev = AUDIT_GENESIS;
  for (let i = 1; i <= n; i++) {
    const base = {
      organizationId: 'lrs',
      schemaVersion: 1 as const,
      sequence: i,
      atIso: new Date(2026, 0, 1, 0, i).toISOString(),
      actorUid: 'u1',
      actorEmail: 'a@b.org',
      actorRole: 'admin' as const,
      action: 'test.action',
      targetCollection: 'lrs_board_documents',
      targetId: `d${i}`,
      summary: `entry ${i}`,
      beforeSha256: null,
      afterSha256: null,
      prevEntryHash: prev,
    };
    const entryHash = await computeAuditEntryHash(base);
    entries.push({ ...base, entryHash });
    prev = entryHash;
  }
  return entries;
}

describe('audit hash chain', () => {
  it('verifies an intact chain', async () => {
    const chain = await buildChain(50);
    expect(await verifyAuditChain(chain)).toEqual({ valid: true, checked: 50 });
  });
  it('detects a modified entry', async () => {
    const chain = await buildChain(10);
    chain[4] = { ...chain[4], summary: 'tampered' };
    const r = await verifyAuditChain(chain);
    expect(r.valid).toBe(false);
    expect(r.brokenAtSequence).toBe(5);
  });
  it('detects a deleted entry', async () => {
    const chain = await buildChain(10);
    chain.splice(6, 1);
    const r = await verifyAuditChain(chain);
    expect(r.valid).toBe(false);
    expect(r.brokenAtSequence).toBe(7);
  });
});
