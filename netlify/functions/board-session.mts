import type { Config, Context } from '@netlify/functions';
import { assertOrgId } from '../../src/shared/board/validate';
import { requireSignedIn, loadMember } from '../lib/board/auth';
import { boardCollection, boardDoc, serialize } from '../lib/board/firebaseAdmin';
import { boardHandler, getQuery, json, badRequest } from '../lib/board/http';
import { governanceOf } from '../lib/board/common';

/**
 * GET /api/board-session?organizationId=lrs
 * Returns the caller's membership, org settings (no sensitive terms), and unread notification count.
 * Non-members get 200 with member:null so the UI can offer "accept invite" or bootstrap.
 */
export default boardHandler(async (req: Request) => {
  if (req.method !== 'GET') throw badRequest('Use GET.');
  const orgId = assertOrgId(getQuery(req, 'organizationId'));
  const signed = await requireSignedIn(req);

  const [member, orgSnap, inviteSnap] = await Promise.all([
    loadMember(orgId, signed.uid),
    boardDoc('lrs_board_organizations', orgId).get(),
    signed.email ? boardDoc('lrs_board_invites', `${orgId}_${signed.email}`).get() : Promise.resolve(null),
  ]);

  const activeMember = member && member.status === 'active' ? member : null;
  const org = orgSnap.exists ? orgSnap.data() : null;

  let unreadNotifications: number | null = null;
  if (activeMember) {
    try {
      const agg = await boardCollection('lrs_board_notifications')
        .where('organizationId', '==', orgId)
        .where('recipientUid', '==', signed.uid)
        .where('readAt', '==', null)
        .count()
        .get();
      unreadNotifications = agg.data().count;
    } catch {
      unreadNotifications = null; // index may still be building
    }
  }

  const pendingInvite =
    !activeMember && inviteSnap && inviteSnap.exists && inviteSnap.get('status') === 'pending'
      ? { role: inviteSnap.get('role'), displayName: inviteSnap.get('displayName') }
      : null;

  return json(req, {
    user: { uid: signed.uid, email: signed.email, emailVerified: signed.emailVerified, name: signed.name },
    isSuperAdmin: signed.isSuperAdmin,
    organizationId: orgId,
    orgExists: Boolean(org),
    member: activeMember ? serialize(activeMember) : null,
    effectiveRole: activeMember ? activeMember.role : signed.isSuperAdmin ? 'admin' : null,
    pendingInvite,
    org: org
      ? serialize({
          name: org.name,
          legalName: org.legalName,
          state: org.state,
          timezone: org.timezone,
          governance: governanceOf(org as never),
          ai: { enabled: org.ai?.enabled ?? true },
          transcription: { enabled: org.transcription?.enabled ?? true },
          legalHold: org.legalHold === true,
        })
      : null,
    unreadNotifications,
  });
});

export const config: Config = {};
export type { Context };
