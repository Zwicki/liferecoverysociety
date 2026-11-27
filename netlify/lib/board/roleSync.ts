import type { BoardRole } from '../../../src/shared/board/constants';
import { boardCollection, usersDoc, type Transaction } from './firebaseAdmin';

const RANK: Record<BoardRole | 'none', number> = {
  none: 0,
  board_member: 1,
  secretary: 2,
  board_chair: 3,
  admin: 4,
};

/**
 * Keep the coarse ecosystem gate `users/{uid}.appRoles.lifeRecoverySociety` in sync with the
 * user's highest ACTIVE board membership across all orgs.
 *
 * Reads happen first (Firestore transaction rule): call `readRoleSync` before writes,
 * then `applyRoleSync` with the result during the write phase.
 */
export async function readRoleSync(
  tx: Transaction,
  uid: string,
  override?: { orgId: string; role: BoardRole | 'none' }
): Promise<{ userExists: boolean; role: BoardRole | 'none' }> {
  const userSnap = await tx.get(usersDoc(uid));
  const membersSnap = await tx.get(
    boardCollection('lrs_board_members').where('uid', '==', uid).where('status', '==', 'active')
  );
  let best: BoardRole | 'none' = 'none';
  for (const d of membersSnap.docs) {
    const orgId = d.get('organizationId') as string;
    if (override && orgId === override.orgId) continue;
    const role = d.get('role') as BoardRole;
    if (RANK[role] > RANK[best]) best = role;
  }
  if (override && RANK[override.role] > RANK[best]) best = override.role;
  return { userExists: userSnap.exists, role: best };
}

export function applyRoleSync(tx: Transaction, uid: string, sync: { userExists: boolean; role: BoardRole | 'none' }) {
  // Only touch existing canonical user docs; never create partial identity docs other apps depend on.
  if (!sync.userExists) return;
  tx.update(usersDoc(uid), { 'appRoles.lifeRecoverySociety': sync.role });
}
