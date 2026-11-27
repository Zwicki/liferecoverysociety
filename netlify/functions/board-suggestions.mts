import {
  assertDocId,
  assertEnum,
  assertInt,
  assertNonEmptyString,
  assertOptionalString,
  assertStringAllowEmpty,
  MAX_TEXT,
} from '../../src/shared/board/validate';
import type { BoardDocumentVersion } from '../../src/shared/board/types';
import { displayName, OFFICERS, requireBoardAuth, isOfficer } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, forbidden, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';

export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, action === 'resolve' ? { roles: OFFICERS } : {});
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;

  if (action === 'create') {
    const documentId = assertDocId(body.documentId, 'documentId');
    const versionId = assertDocId(body.versionId, 'versionId');
    const anchorText = assertNonEmptyString(body.anchorText, 'anchorText', 5000);
    const suggestedText = assertStringAllowEmpty(body.suggestedText ?? '', 'suggestedText', MAX_TEXT);
    const rationale = assertNonEmptyString(body.rationale, 'rationale', 2000);
    const startOffset = assertInt(body.startOffset, 'startOffset', 0, 10_000_000);
    const endOffset = assertInt(body.endOffset, 'endOffset', 1, 10_000_000);
    if (endOffset <= startOffset) throw badRequest('Invalid text selection.');

    const { suggestionId, title } = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const [docSnap, verSnap] = await Promise.all([
        tx.get(boardDoc('lrs_board_documents', documentId)),
        tx.get(boardDoc('lrs_board_document_versions', versionId)),
      ]);
      if (!docSnap.exists || docSnap.get('organizationId') !== orgId) throw notFound('Document not found.');
      if (!verSnap.exists || verSnap.get('documentId') !== documentId) throw notFound('Version not found.');
      const version = verSnap.data() as BoardDocumentVersion;
      if (version.status === 'superseded') throw conflict('This version has been superseded. Suggest edits on the current version.');
      if (version.bodyMarkdown.slice(startOffset, endOffset) !== anchorText) throw conflict('The selected text no longer matches the document. Refresh and try again.');
      if (suggestedText === anchorText) throw badRequest('Your suggestion is identical to the existing text.');
      const ref = boardCollection('lrs_board_document_suggestions').doc();
      const suggestion = {
        ...newAuditFields(orgId, ctx.uid),
        documentId,
        versionId,
        authorUid: ctx.uid,
        authorName: displayName(ctx),
        anchorText,
        startOffset,
        endOffset,
        suggestedText,
        rationale,
        status: 'open',
        aiGenerated: false,
      };
      tx.create(ref, suggestion);
      await audit.log({ action: 'suggestion.create', targetCollection: 'lrs_board_document_suggestions', targetId: ref.id, summary: `${displayName(ctx)} suggested an edit to "${docSnap.get('title')}" v${version.versionNumber}.`, after: suggestion });
      audit.flush();
      return { suggestionId: ref.id, title: docSnap.get('title') as string };
    });

    const officers = (await activeMembers(orgId)).filter((m) => isOfficer(m.role) && m.uid !== ctx.uid);
    await notify(orgId, recipientsFromMembers(officers), {
      type: 'suggestion_added',
      title: `New suggested edit: ${title}`,
      body: `${displayName(ctx)} suggested an edit.`,
      link: `/board/documents/${documentId}`,
    }, ctx.uid);
    return json(req, { suggestionId });
  }

  const suggestionId = assertDocId(body.suggestionId, 'suggestionId');

  if (action === 'resolve' || action === 'withdraw') {
    const status = action === 'withdraw' ? 'withdrawn' : assertEnum(body.status, 'status', ['accepted', 'rejected'] as const);
    const note = assertOptionalString(body.resolutionNote, 'resolutionNote', 2000);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const ref = boardDoc('lrs_board_document_suggestions', suggestionId);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Suggestion not found.');
      if (snap.get('status') !== 'open') throw conflict('This suggestion has already been resolved.');
      if (action === 'withdraw' && snap.get('authorUid') !== ctx.uid) throw forbidden('Only the author can withdraw a suggestion.');
      tx.update(ref, {
        status,
        resolvedBy: ctx.uid,
        resolvedAt: Timestamp.now(),
        ...(note ? { resolutionNote: note } : {}),
        ...touchFields(ctx.uid),
      });
      await audit.log({ action: `suggestion.${status}`, targetCollection: 'lrs_board_document_suggestions', targetId: suggestionId, summary: `Suggestion ${status} by ${displayName(ctx)}.` });
      audit.flush();
    });
    return json(req, { status });
  }

  throw badRequest('Unknown action.');
});
