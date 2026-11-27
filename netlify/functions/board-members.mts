import type { BoardRole } from '../../src/shared/board/constants';
import {
  assertBoardRole,
  assertBoolean,
  assertDocId,
  assertEmail,
  assertIsoDateOnly,
  assertNonEmptyString,
  assertOptionalBoolean,
  assertOptionalString,
} from '../../src/shared/board/validate';
import { CHAIR_OR_ADMIN, memberDocId, OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import {
  boardCollection,
  boardDoc,
  newAuditFields,
  runBoardTransaction,
  serialize,
  Timestamp,
  touchFields,
} from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getAction, getClientMeta, getQuery, json, notFound, readJson, publicBaseUrl } from '../lib/board/http';
import { sendLinkEmail } from '../lib/board/notify';
import { applyRoleSync, readRoleSync } from '../lib/board/roleSync';

const INVITE_DAYS = 30;

export default boardHandler(async (req, { ip }) => {
  const action = getAction(req);

  if (req.method === 'GET') {
    const ctx = await requireBoardAuth(req, getQuery(req, 'organizationId'), { roles: OFFICERS });
    const [members, invites] = await Promise.all([
      boardCollection('lrs_board_members').where('organizationId', '==', ctx.organizationId).get(),
      boardCollection('lrs_board_invites').where('organizationId', '==', ctx.organizationId).where('status', '==', 'pending').get(),
    ]);
    return json(
      req,
      serialize({
        members: members.docs.map((d) => ({ id: d.id, ...d.data() })),
        invites: invites.docs.map((d) => ({ id: d.id, ...d.data() })),
      })
    );
  }

  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);

  // Any active member may update their own notification preference.
  if (req.method === 'PATCH' && action === 'self-prefs') {
    const self = await requireBoardAuth(req, body.organizationId, { allowSuperAdminWithoutMembership: false });
    const emailPref = assertBoolean(body.emailNotifications, 'emailNotifications');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, self.organizationId, actorFromContext(self, meta));
      tx.update(boardDoc('lrs_board_members', self.member!.id), { notificationPrefs: { email: emailPref }, ...touchFields(self.uid) });
      await audit.log({ action: 'member.prefs', targetCollection: 'lrs_board_members', targetId: self.member!.id, summary: `Email notifications ${emailPref ? 'on' : 'off'}.` });
      audit.flush();
    });
    return json(req, { emailNotifications: emailPref });
  }

  const ctx = await requireBoardAuth(req, body.organizationId, { roles: CHAIR_OR_ADMIN, requireVerifiedEmail: true });
  const actor = actorFromContext(ctx, meta);
  const isAdmin = ctx.role === 'admin';
  const guardRoleGrant = (role: BoardRole) => {
    if (role === 'admin' && !isAdmin) throw forbidden('Only an admin can grant the admin role.');
  };

  if (req.method === 'POST' && action === 'invite') {
    const email = assertEmail(body.email);
    const displayName = assertNonEmptyString(body.displayName, 'displayName', 120);
    const role = assertBoardRole(body.role);
    guardRoleGrant(role);
    const isVotingMember = assertBoolean(body.isVotingMember ?? true, 'isVotingMember');
    const officerTitle = assertOptionalString(body.officerTitle, 'officerTitle', 80);
    const inviteId = `${ctx.organizationId}_${email}`;

    await runBoardTransaction(async (tx) => {
      const ref = boardDoc('lrs_board_invites', inviteId);
      const audit = await openAudit(tx, ctx.organizationId, actor);
      const existingMember = await tx.get(
        boardCollection('lrs_board_members')
          .where('organizationId', '==', ctx.organizationId)
          .where('email', '==', email)
          .where('status', '==', 'active')
          .limit(1)
      );
      if (!existingMember.empty) throw conflict('That person is already an active board member.');
      const invite = {
        ...newAuditFields(ctx.organizationId, ctx.uid),
        email,
        displayName,
        role,
        isVotingMember,
        ...(officerTitle ? { officerTitle } : {}),
        status: 'pending',
        expiresAt: Timestamp.fromMillis(Date.now() + INVITE_DAYS * 86400000),
      };
      tx.set(ref, invite);
      await audit.log({ action: 'member.invite', targetCollection: 'lrs_board_invites', targetId: inviteId, summary: `Invited ${email} as ${role}.`, after: invite });
      audit.flush();
    });

    const emailed = await sendLinkEmail(
      email,
      'You are invited to the Life Recovery Society Board Portal',
      `${displayName},\n\nYou have been invited to join the Life Recovery Society board portal as ${role.replace('_', ' ')}.\n\nSign in with this email address (${email}) to accept:\n${publicBaseUrl()}/board/accept?org=${ctx.organizationId}\n\nThis invitation expires in ${INVITE_DAYS} days.`
    );
    return json(req, { inviteId, emailed });
  }

  if (req.method === 'POST' && action === 'revoke-invite') {
    const email = assertEmail(body.email);
    const inviteId = `${ctx.organizationId}_${email}`;
    await runBoardTransaction(async (tx) => {
      const ref = boardDoc('lrs_board_invites', inviteId);
      const audit = await openAudit(tx, ctx.organizationId, actor);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('status') !== 'pending') throw notFound('No pending invite for that email.');
      tx.update(ref, { status: 'revoked', ...touchFields(ctx.uid) });
      await audit.log({ action: 'member.invite_revoke', targetCollection: 'lrs_board_invites', targetId: inviteId, summary: `Invite for ${email} revoked.` });
      audit.flush();
    });
    return json(req, { revoked: true });
  }

  if ((req.method === 'PATCH' && action === 'update') || (req.method === 'POST' && (action === 'deactivate' || action === 'reactivate'))) {
    const uid = assertDocId(body.uid, 'uid');
    const memberId = memberDocId(ctx.organizationId, uid);

    const updated = await runBoardTransaction(async (tx) => {
      const ref = boardDoc('lrs_board_members', memberId);
      const audit = await openAudit(tx, ctx.organizationId, actor);
      const snap = await tx.get(ref);
      if (!snap.exists) throw notFound('Member not found.');
      const before = snap.data()!;
      if (before.role === 'admin' && !isAdmin) throw forbidden('Only an admin can change another admin.');

      const admins = await tx.get(
        boardCollection('lrs_board_members')
          .where('organizationId', '==', ctx.organizationId)
          .where('role', '==', 'admin')
          .where('status', '==', 'active')
      );

      const update: Record<string, unknown> = { ...touchFields(ctx.uid) };
      let summary = '';
      let newRole: BoardRole | 'none' = before.role;

      if (action === 'update') {
        if (body.role !== undefined) {
          const role = assertBoardRole(body.role);
          guardRoleGrant(role);
          update.role = role;
          newRole = role;
        }
        const voting = assertOptionalBoolean(body.isVotingMember, 'isVotingMember');
        if (voting !== undefined) update.isVotingMember = voting;
        if (body.officerTitle !== undefined) update.officerTitle = assertOptionalString(body.officerTitle, 'officerTitle', 80) || '';
        if (body.displayName !== undefined) update.displayName = assertNonEmptyString(body.displayName, 'displayName', 120);
        if (body.termStart !== undefined) update.termStart = assertIsoDateOnly(body.termStart, 'termStart') || '';
        if (body.termEnd !== undefined) update.termEnd = assertIsoDateOnly(body.termEnd, 'termEnd') || '';
        if (body.emailNotifications !== undefined)
          update.notificationPrefs = { email: assertBoolean(body.emailNotifications, 'emailNotifications') };
        summary = `Member ${before.email} updated.`;
      } else if (action === 'deactivate') {
        update.status = 'inactive';
        update.deactivatedAt = Timestamp.now();
        newRole = 'none';
        summary = `Member ${before.email} deactivated.`;
      } else {
        update.status = 'active';
        update.activatedAt = Timestamp.now();
        summary = `Member ${before.email} reactivated.`;
      }

      const removesAdmin =
        before.role === 'admin' && before.status === 'active' && (update.status === 'inactive' || (update.role && update.role !== 'admin'));
      if (removesAdmin && admins.size <= 1) throw conflict('The board must keep at least one active admin.');

      const sync = await readRoleSync(tx, uid, { orgId: ctx.organizationId, role: newRole === 'none' ? 'none' : (update.role as BoardRole) || before.role });
      tx.update(ref, update);
      applyRoleSync(tx, uid, sync);
      await audit.log({ action: `member.${action}`, targetCollection: 'lrs_board_members', targetId: memberId, summary, before, after: { ...before, ...update } });
      audit.flush();
      return { ...before, ...update };
    });
    return json(req, serialize({ member: updated }));
  }

  throw badRequest('Unknown action.');
});
