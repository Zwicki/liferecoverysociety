import type { BoardAuditEntry } from './types';
import { canonicalJson, sha256Hex } from './hash';

export const AUDIT_GENESIS = 'GENESIS';

/** Fields covered by the audit hash chain (everything except entryHash and the Firestore `at` Timestamp). */
export function auditHashPayload(entry: Omit<BoardAuditEntry, 'entryHash' | 'at' | 'id'>): Record<string, unknown> {
  return {
    organizationId: entry.organizationId,
    schemaVersion: entry.schemaVersion,
    sequence: entry.sequence,
    atIso: entry.atIso,
    actorUid: entry.actorUid,
    actorEmail: entry.actorEmail,
    actorRole: entry.actorRole,
    action: entry.action,
    targetCollection: entry.targetCollection,
    targetId: entry.targetId,
    summary: entry.summary,
    beforeSha256: entry.beforeSha256 ?? null,
    afterSha256: entry.afterSha256 ?? null,
    prevEntryHash: entry.prevEntryHash,
    ipHash: entry.ipHash ?? null,
    userAgent: entry.userAgent ?? null,
  };
}

export async function computeAuditEntryHash(entry: Omit<BoardAuditEntry, 'entryHash' | 'at' | 'id'>): Promise<string> {
  return sha256Hex(entry.prevEntryHash + canonicalJson(auditHashPayload(entry)));
}

/**
 * Verify a chain of audit entries sorted by ascending sequence.
 * Returns the first broken sequence, if any.
 */
export async function verifyAuditChain(
  entries: Array<Omit<BoardAuditEntry, 'at' | 'id'>>
): Promise<{ valid: boolean; checked: number; brokenAtSequence?: number; reason?: string }> {
  let prev = AUDIT_GENESIS;
  let expectedSeq = entries.length > 0 ? entries[0].sequence : 1;
  for (const e of entries) {
    if (e.sequence !== expectedSeq) {
      return { valid: false, checked: expectedSeq - 1, brokenAtSequence: expectedSeq, reason: 'Missing or out-of-order sequence number' };
    }
    if (e.sequence === 1 && e.prevEntryHash !== AUDIT_GENESIS) {
      return { valid: false, checked: 0, brokenAtSequence: 1, reason: 'First entry does not start the chain' };
    }
    if (e.sequence > 1 && entries[0].sequence !== e.sequence && e.prevEntryHash !== prev) {
      return { valid: false, checked: e.sequence - 1, brokenAtSequence: e.sequence, reason: 'Previous-hash link does not match' };
    }
    const recomputed = await computeAuditEntryHash(e);
    if (recomputed !== e.entryHash) {
      return { valid: false, checked: e.sequence - 1, brokenAtSequence: e.sequence, reason: 'Entry contents were modified' };
    }
    prev = e.entryHash;
    expectedSeq++;
  }
  return { valid: true, checked: entries.length };
}
