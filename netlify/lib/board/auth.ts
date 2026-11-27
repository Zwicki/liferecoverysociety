import { SUPER_ADMIN_EMAIL, OFFICER_ROLES, type BoardRole } from '../../../src/shared/board/constants';
import type { BoardMember } from '../../../src/shared/board/types';
import { assertOrgId } from '../../../src/shared/board/validate';
import { adminAuth, boardDoc } from './firebaseAdmin';
import { forbidden, unauthorized } from './http';

export interface SignedInContext {
  uid: string;
  email: string;
  emailVerified: boolean;
  name: string;
  isSuperAdmin: boolean;
}

export interface BoardContext extends SignedInContext {
  organizationId: string;
  member: (BoardMember & { id: string }) | null;
  /** Effective role: member role, or 'admin' for the verified super admin. */
  role: BoardRole;
  actorRole: BoardRole | 'super_admin';
}

export function memberDocId(orgId: string, uid: string): string {
  return `${orgId}_${uid}`;
}

export async function requireSignedIn(req: Request): Promise<SignedInContext> {
  const header = req.headers.get('authorization') || '';
  const match = header.match(/^Bearer\s+(.+)$/i);
  if (!match) throw unauthorized();
  let decoded;
  try {
    decoded = await adminAuth().verifyIdToken(match[1], true);
  } catch {
    throw unauthorized('Your sign-in has expired. Please sign in again.');
  }
  const email = String(decoded.email || '').toLowerCase();
  const emailVerified = decoded.email_verified === true;
  return {
    uid: decoded.uid,
    email,
    emailVerified,
    name: String(decoded.name || email.split('@')[0] || 'Board Member'),
    isSuperAdmin: email === SUPER_ADMIN_EMAIL && emailVerified,
  };
}

export async function loadMember(orgId: string, uid: string): Promise<(BoardMember & { id: string }) | null> {
  const snap = await boardDoc('lrs_board_members', memberDocId(orgId, uid)).get();
  if (!snap.exists) return null;
  return { id: snap.id, ...(snap.data() as BoardMember) };
}

export interface RequireBoardOptions {
  roles?: readonly BoardRole[];
  requireVerifiedEmail?: boolean;
  requireVoting?: boolean;
  /** Allow the super admin through even without a membership doc (bootstrap/session). */
  allowSuperAdminWithoutMembership?: boolean;
}

export async function requireBoardAuth(
  req: Request,
  organizationId: unknown,
  opts: RequireBoardOptions = {}
): Promise<BoardContext> {
  const orgId = assertOrgId(organizationId);
  const signed = await requireSignedIn(req);
  const member = await loadMember(orgId, signed.uid);
  const activeMember = member && member.status === 'active' ? member : null;

  if (!activeMember) {
    if (signed.isSuperAdmin && opts.allowSuperAdminWithoutMembership !== false) {
      return { ...signed, organizationId: orgId, member: null, role: 'admin', actorRole: 'super_admin' };
    }
    throw forbidden('You are not an active member of this board.');
  }

  const role: BoardRole = signed.isSuperAdmin ? 'admin' : activeMember.role;

  if (opts.roles && !opts.roles.includes(role) && !signed.isSuperAdmin) {
    throw forbidden('Your board role does not allow this action.');
  }
  if (opts.requireVerifiedEmail && !signed.emailVerified) {
    throw forbidden('Please verify your email address before doing this.');
  }
  if (opts.requireVoting && !activeMember.isVotingMember) {
    throw forbidden('Only voting directors can do this.');
  }

  return {
    ...signed,
    organizationId: orgId,
    member: activeMember,
    role,
    actorRole: signed.isSuperAdmin ? 'super_admin' : role,
  };
}

export function isOfficer(role: BoardRole): boolean {
  return OFFICER_ROLES.includes(role);
}

export const OFFICERS = OFFICER_ROLES;
export const CHAIR_OR_ADMIN: readonly BoardRole[] = ['admin', 'board_chair'];

export function displayName(ctx: BoardContext): string {
  return ctx.member?.displayName || ctx.name;
}
