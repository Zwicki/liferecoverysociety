import { AUDIT_GENESIS, computeAuditEntryHash } from '../../../src/shared/board/audit';
import { sha256Json } from '../../../src/shared/board/hash';
import type { BoardAuditEntry } from '../../../src/shared/board/types';
import { boardCollection, boardDoc, Timestamp, type Transaction } from './firebaseAdmin';

export interface AuditActor {
  uid: string;
  email: string;
  actorRole: BoardAuditEntry['actorRole'];
  ipHash?: string;
  userAgent?: string;
}

export interface AuditInput {
  action: string;
  targetCollection: string;
  targetId: string;
  summary: string;
  before?: unknown;
  after?: unknown;
}

/**
 * Tamper-evident audit chain writer.
 *
 * Usage inside a Firestore transaction (ALL reads must happen before any write):
 *   const audit = await openAudit(tx, orgId, actor);   // performs the head read
 *   ...other tx.get() reads...
 *   ...tx.set()/tx.update() writes...
 *   await audit.log({...});   // stage one or more entries
 *   audit.flush();            // stage the head update (call once, last)
 */
export async function openAudit(tx: Transaction, organizationId: string, actor: AuditActor) {
  const headRef = boardDoc('lrs_board_audit_heads', organizationId);
  const headSnap = await tx.get(headRef);
  let lastSequence = headSnap.exists ? Number(headSnap.get('lastSequence') || 0) : 0;
  let lastEntryHash = headSnap.exists ? String(headSnap.get('lastEntryHash') || AUDIT_GENESIS) : AUDIT_GENESIS;
  let dirty = false;

  return {
    async log(input: AuditInput): Promise<void> {
      const atDate = new Date();
      const base: Omit<BoardAuditEntry, 'entryHash' | 'at' | 'id'> = {
        organizationId,
        schemaVersion: 1,
        sequence: lastSequence + 1,
        atIso: atDate.toISOString(),
        actorUid: actor.uid,
        actorEmail: actor.email,
        actorRole: actor.actorRole,
        action: input.action,
        targetCollection: input.targetCollection,
        targetId: input.targetId,
        summary: input.summary.slice(0, 500),
        beforeSha256: input.before === undefined || input.before === null ? null : await sha256Json(input.before),
        afterSha256: input.after === undefined || input.after === null ? null : await sha256Json(input.after),
        prevEntryHash: lastEntryHash,
        ...(actor.ipHash ? { ipHash: actor.ipHash } : {}),
        ...(actor.userAgent ? { userAgent: actor.userAgent } : {}),
      };
      const entryHash = await computeAuditEntryHash(base);
      const ref = boardCollection('lrs_board_audit_log').doc(`${organizationId}_${String(base.sequence).padStart(9, '0')}`);
      tx.create(ref, { ...base, at: Timestamp.fromDate(atDate), entryHash });
      lastSequence = base.sequence;
      lastEntryHash = entryHash;
      dirty = true;
    },
    flush(): void {
      if (!dirty) return;
      tx.set(headRef, {
        organizationId,
        lastSequence,
        lastEntryHash,
        updatedAt: Timestamp.now(),
      });
    },
  };
}

export function actorFromContext(
  ctx: { uid: string; email: string; actorRole: BoardAuditEntry['actorRole'] },
  meta?: { ipHash: string; userAgent: string }
): AuditActor {
  return { uid: ctx.uid, email: ctx.email, actorRole: ctx.actorRole, ipHash: meta?.ipHash, userAgent: meta?.userAgent };
}

export const SYSTEM_ACTOR: AuditActor = { uid: 'system', email: 'system', actorRole: 'system' };
