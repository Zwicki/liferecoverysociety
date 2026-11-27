import { assertOrgId } from '../../src/shared/board/validate';
import type { BoardRole } from '../../src/shared/board/constants';
import { memberDocId, requireSignedIn } from '../lib/board/auth';
import { openAudit } from '../lib/board/audit';
import { boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { applyRoleSync, readRoleSync } from '../lib/board/roleSync';

/** POST /api/board-accept-invite { organizationId } — the invitee accepts using their verified sign-in email. */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const orgId = assertOrgId(body.organizationId);
  const signed = await requireSignedIn(req);
  if (!signed.emailVerified) throw forbidden('Please verify your email address first (check your inbox for the verification link).');
  const meta = await getClientMeta(req, ip);
  const inviteId = `${orgId}_${signed.email}`;
  const memberId = memberDocId(orgId, signed.uid);

  const result = await runBoardTransaction(async (tx) => {
    const inviteRef = boardDoc('lrs_board_invites', inviteId);
    const memberRef = boardDoc('lrs_board_members', memberId);
    const audit = await openAudit(tx, orgId, { uid: signed.uid, email: signed.email, actorRole: 'board_member', ...meta });
    const [inviteSnap, memberSnap] = await Promise.all([tx.get(inviteRef), tx.get(memberRef)]);
    if (!inviteSnap.exists || inviteSnap.get('status') !== 'pending') throw notFound('No pending invitation was found for this email address.');
    const invite = inviteSnap.data()!;
    if ((invite.expiresAt as Timestamp).toMillis() < Date.now()) throw conflict('This invitation has expired. Ask the board chair to send a new one.');
    if (memberSnap.exists && memberSnap.get('status') === 'active') throw conflict('You are already an active member of this board.');
    const role = invite.role as BoardRole;
    const sync = await readRoleSync(tx, signed.uid, { orgId, role });

    const member = {
      ...newAuditFields(orgId, signed.uid),
      uid: signed.uid,
      email: signed.email,
      displayName: invite.displayName || signed.name,
      role,
      ...(invite.officerTitle ? { officerTitle: invite.officerTitle } : {}),
      isVotingMember: invite.isVotingMember !== false,
      status: 'active',
      activatedAt: Timestamp.now(),
      notificationPrefs: { email: true },
    };
    tx.set(memberRef, member);
    tx.update(inviteRef, { status: 'accepted', acceptedUid: signed.uid, acceptedAt: Timestamp.now(), ...touchFields(signed.uid) });
    applyRoleSync(tx, signed.uid, sync);
    await audit.log({ action: 'member.accept_invite', targetCollection: 'lrs_board_members', targetId: memberId, summary: `${signed.email} accepted invitation as ${role}.`, after: member });
    audit.flush();
    return { role };
  });
  return json(req, result);
});
