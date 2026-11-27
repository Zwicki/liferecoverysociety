import { AGENDA_ITEM_TYPES } from '../../src/shared/board/constants';
import { assertBoolean, assertDocId, assertEnum, assertNonEmptyString, assertOptionalString, MAX_TEXT } from '../../src/shared/board/validate';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';

/** Agenda items: POST ?action=create|update|reorder|delete (officers). */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST' && req.method !== 'PATCH') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;
  const meetingId = assertDocId(body.meetingId, 'meetingId');

  const result = await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actor);
    const mSnap = await tx.get(boardDoc('lrs_board_meetings', meetingId));
    if (!mSnap.exists || mSnap.get('organizationId') !== orgId) throw notFound('Meeting not found.');
    if (['minutes_approved', 'cancelled'].includes(mSnap.get('status'))) throw conflict('The agenda for this meeting is locked.');
    const itemsSnap = await tx.get(boardCollection('lrs_board_agenda_items').where('organizationId', '==', orgId).where('meetingId', '==', meetingId));

    if (action === 'create') {
      const title = assertNonEmptyString(body.title, 'title');
      const itemType = assertEnum(body.itemType ?? 'new_business', 'itemType', AGENDA_ITEM_TYPES);
      const isClosedSession = itemType === 'executive_session' || body.isClosedSession === true;
      const orders = itemsSnap.docs.map((d) => d.get('order') as number).filter((o) => o < 99);
      const ref = boardCollection('lrs_board_agenda_items').doc();
      const item = {
        ...newAuditFields(orgId, ctx.uid),
        meetingId,
        order: (orders.length ? Math.max(...orders) : 1) + 1,
        title,
        description: assertOptionalString(body.description, 'description', MAX_TEXT) || '',
        itemType,
        isClosedSession,
        ...(body.presenterUid ? { presenterUid: assertDocId(body.presenterUid, 'presenterUid') } : {}),
        ...(body.linkedDocumentId ? { linkedDocumentId: assertDocId(body.linkedDocumentId, 'linkedDocumentId') } : {}),
        ...(body.expectedMotionText ? { expectedMotionText: assertOptionalString(body.expectedMotionText, 'expectedMotionText', 4000) } : {}),
        status: 'pending',
      };
      tx.create(ref, item);
      await audit.log({ action: 'agenda.create', targetCollection: 'lrs_board_agenda_items', targetId: ref.id, summary: `Agenda item "${title}" added${isClosedSession ? ' (closed session)' : ''}.` });
      audit.flush();
      return { agendaItemId: ref.id };
    }

    if (action === 'reorder') {
      const ids: string[] = Array.isArray(body.orderedIds) ? body.orderedIds.map((x) => assertDocId(x, 'id')) : [];
      const byId = new Map(itemsSnap.docs.map((d) => [d.id, d]));
      ids.forEach((id, i) => {
        const d = byId.get(id);
        if (!d) throw badRequest('Unknown agenda item.');
        if (d.get('itemType') === 'adjournment') return;
        tx.update(d.ref, { order: i + 1, ...touchFields(ctx.uid) });
      });
      await audit.log({ action: 'agenda.reorder', targetCollection: 'lrs_board_meetings', targetId: meetingId, summary: 'Agenda reordered.' });
      audit.flush();
      return { reordered: true };
    }

    const agendaItemId = assertDocId(body.agendaItemId, 'agendaItemId');
    const item = itemsSnap.docs.find((d) => d.id === agendaItemId);
    if (!item) throw notFound('Agenda item not found.');

    if (action === 'update') {
      const update: Record<string, unknown> = { ...touchFields(ctx.uid) };
      if (body.title !== undefined) update.title = assertNonEmptyString(body.title, 'title');
      if (body.description !== undefined) update.description = assertOptionalString(body.description, 'description', MAX_TEXT) || '';
      if (body.itemType !== undefined) update.itemType = assertEnum(body.itemType, 'itemType', AGENDA_ITEM_TYPES);
      if (body.isClosedSession !== undefined) update.isClosedSession = assertBoolean(body.isClosedSession, 'isClosedSession');
      if (body.status !== undefined) update.status = assertEnum(body.status, 'status', ['pending', 'in_progress', 'done', 'deferred'] as const);
      if (body.expectedMotionText !== undefined) update.expectedMotionText = assertOptionalString(body.expectedMotionText, 'expectedMotionText', 4000) || '';
      tx.update(item.ref, update);
      await audit.log({ action: 'agenda.update', targetCollection: 'lrs_board_agenda_items', targetId: agendaItemId, summary: `Agenda item "${item.get('title')}" updated.` });
      audit.flush();
      return { updated: true };
    }

    if (action === 'delete') {
      if (['call_to_order', 'adjournment'].includes(item.get('itemType'))) throw conflict('Call to order and adjournment cannot be removed.');
      tx.delete(item.ref);
      await audit.log({ action: 'agenda.delete', targetCollection: 'lrs_board_agenda_items', targetId: agendaItemId, summary: `Agenda item "${item.get('title')}" removed.` });
      audit.flush();
      return { deleted: true };
    }
    throw badRequest('Unknown action.');
  });
  return json(req, result);
});
