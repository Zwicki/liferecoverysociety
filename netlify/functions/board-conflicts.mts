import { assertEnum, assertInt, assertNonEmptyString, assertOptionalString } from '../../src/shared/board/validate';
import { displayName, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, getClientMeta, json, readJson } from '../lib/board/http';

/** POST /api/board-conflicts — a member records their own conflict-of-interest disclosure. */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { allowSuperAdminWithoutMembership: false });
  const scope = assertEnum(body.scope, 'scope', ['annual', 'motion'] as const);
  const description = assertNonEmptyString(body.description, 'description', 4000);
  const year = scope === 'annual' ? assertInt(body.year ?? new Date().getFullYear(), 'year', 2000, 2100) : undefined;
  const motionId = scope === 'motion' ? assertNonEmptyString(body.motionId, 'motionId', 128) : assertOptionalString(body.motionId, 'motionId', 128);

  const id = await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, ctx.organizationId, actorFromContext(ctx, meta));
    const ref = boardCollection('lrs_board_conflict_disclosures').doc();
    const disclosure = {
      ...newAuditFields(ctx.organizationId, ctx.uid),
      uid: ctx.uid,
      memberName: displayName(ctx),
      scope,
      ...(year ? { year } : {}),
      ...(motionId ? { motionId } : {}),
      description,
      disclosedAt: Timestamp.now(),
    };
    tx.create(ref, disclosure);
    if (scope === 'annual' && ctx.member) {
      tx.update(boardDoc('lrs_board_members', ctx.member.id), { annualConflictDisclosureYear: year, ...touchFields(ctx.uid) });
    }
    await audit.log({ action: 'conflict.disclose', targetCollection: 'lrs_board_conflict_disclosures', targetId: ref.id, summary: `${displayName(ctx)} filed a ${scope} conflict-of-interest disclosure.`, after: disclosure });
    audit.flush();
    return ref.id;
  });
  return json(req, { disclosureId: id });
});
