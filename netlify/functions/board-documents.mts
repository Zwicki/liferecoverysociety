import {
  assertDocId,
  assertDocType,
  assertInt,
  assertIsoDateOnly,
  assertNonEmptyString,
  assertOptionalString,
  addMonthsIso,
  MAX_DOC_BODY,
} from '../../src/shared/board/validate';
import type { BoardDocument, BoardDocumentSuggestion, BoardDocumentVersion } from '../../src/shared/board/types';
import { CHAIR_OR_ADMIN, OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { applySuggestionsToBody, bodyHash, stageAdoptVersion } from '../lib/board/documents';
import { boardBucket, boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { activeMembers, notify, recipientsFromMembers } from '../lib/board/notify';
import { getOrg, governanceOf } from '../lib/board/common';

const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;
const ALLOWED_ATTACHMENT_TYPES: Record<string, string> = {
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/msword': 'doc',
  'application/pdf': 'pdf',
};

export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req, 600_000);
  const meta = await getClientMeta(req, ip);
  const allowedRoles =
    action === 'attachment-download-url'
      ? undefined
      : action === 'retire' || action === 'record-adoption'
      ? CHAIR_OR_ADMIN
      : OFFICERS;
  const ctx = await requireBoardAuth(req, body.organizationId, allowedRoles ? { roles: allowedRoles } : {});
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;

  const loadDocAndVersion = async (tx: FirebaseFirestore.Transaction, documentId: string, versionId?: string) => {
    const docSnap = await tx.get(boardDoc('lrs_board_documents', documentId));
    if (!docSnap.exists || docSnap.get('organizationId') !== orgId) throw notFound('Document not found.');
    let version: (BoardDocumentVersion & { id: string }) | null = null;
    if (versionId) {
      const vSnap = await tx.get(boardDoc('lrs_board_document_versions', versionId));
      if (!vSnap.exists || vSnap.get('documentId') !== documentId) throw notFound('Version not found.');
      version = { id: vSnap.id, ...(vSnap.data() as BoardDocumentVersion) };
    }
    return { doc: docSnap.data() as BoardDocument, version };
  };

  // ---- Create a new governance document (optionally importing an already-adopted baseline) ----
  if (action === 'create') {
    const docType = assertDocType(body.docType);
    const title = assertNonEmptyString(body.title, 'title');
    const policyNumber = assertOptionalString(body.policyNumber, 'policyNumber', 40);
    const initialBody = assertNonEmptyString(body.initialBody, 'initialBody', MAX_DOC_BODY);
    const importedBaseline = body.importedBaseline === true;
    const adoptedDate = importedBaseline ? assertIsoDateOnly(body.adoptedAt, 'adoptedAt') : undefined;
    if (importedBaseline && !adoptedDate) throw badRequest('Enter the date this document was originally adopted.');
    const effectiveDate = assertIsoDateOnly(body.effectiveDate, 'effectiveDate');
    const changeSummary = assertOptionalString(body.changeSummary, 'changeSummary', 1000) || (importedBaseline ? 'Imported adopted baseline.' : 'Initial draft.');
    const org = await getOrg(orgId);
    const cadence = body.reviewCadenceMonths !== undefined ? assertInt(body.reviewCadenceMonths, 'reviewCadenceMonths', 1, 60) : governanceOf(org).policyReviewCadenceMonths;
    const sha = await bodyHash(initialBody);

    const ids = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const docRef = boardCollection('lrs_board_documents').doc();
      const verRef = boardCollection('lrs_board_document_versions').doc();
      const version = {
        ...newAuditFields(orgId, ctx.uid),
        documentId: docRef.id,
        versionNumber: 1,
        bodyMarkdown: initialBody,
        bodySha256: sha,
        changeSummary,
        status: importedBaseline ? 'adopted' : 'draft',
        basedOnVersionId: null,
        adoptedByMotionId: null,
        importedBaseline,
        ...(importedBaseline ? { adoptedAt: new Date(`${adoptedDate}T12:00:00Z`) } : {}),
        ...(effectiveDate ? { effectiveDate } : {}),
      };
      const doc = {
        ...newAuditFields(orgId, ctx.uid),
        docType,
        title,
        ...(policyNumber ? { policyNumber } : {}),
        status: importedBaseline ? 'adopted' : 'draft',
        currentVersionId: importedBaseline ? verRef.id : null,
        currentVersionNumber: importedBaseline ? 1 : null,
        workingVersionId: importedBaseline ? null : verRef.id,
        latestVersionNumber: 1,
        reviewCadenceMonths: cadence,
        ...(importedBaseline ? { adoptedAt: new Date(`${adoptedDate}T12:00:00Z`), nextReviewDue: addMonthsIso(adoptedDate!, cadence) } : {}),
        isPublic: false,
      };
      tx.create(docRef, doc);
      tx.create(verRef, version);
      await audit.log({ action: 'document.create', targetCollection: 'lrs_board_documents', targetId: docRef.id, summary: `Document "${title}" created${importedBaseline ? ' (imported adopted baseline)' : ''}.`, after: doc });
      await audit.log({ action: 'document.version.create', targetCollection: 'lrs_board_document_versions', targetId: verRef.id, summary: `Version 1 of "${title}" created.`, after: { ...version, bodyMarkdown: undefined, bodySha256: sha } });
      audit.flush();
      return { documentId: docRef.id, versionId: verRef.id };
    });
    return json(req, ids);
  }

  const documentId = assertDocId(body.documentId, 'documentId');

  if (action === 'new-version' || action === 'apply-suggestions') {
    const changeSummary = assertNonEmptyString(body.changeSummary ?? (action === 'apply-suggestions' ? 'Applied accepted suggestions.' : ''), 'changeSummary', 1000);
    const basedOnVersionId = assertDocId(body.basedOnVersionId ?? body.versionId, 'basedOnVersionId');
    const suggestionIds: string[] = action === 'apply-suggestions' && Array.isArray(body.suggestionIds) ? body.suggestionIds.map((s) => assertDocId(s, 'suggestionId')) : [];
    if (action === 'apply-suggestions' && suggestionIds.length === 0) throw badRequest('Select at least one accepted suggestion.');
    const providedBody = action === 'new-version' ? assertNonEmptyString(body.bodyMarkdown, 'bodyMarkdown', MAX_DOC_BODY) : null;

    const result = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc, version: base } = await loadDocAndVersion(tx, documentId, basedOnVersionId);
      if (doc.status === 'retired') throw conflict('This document is retired.');
      const suggestionSnaps = await Promise.all(suggestionIds.map((id) => tx.get(boardDoc('lrs_board_document_suggestions', id))));
      const suggestions = suggestionSnaps.map((s) => {
        if (!s.exists || s.get('documentId') !== documentId || s.get('versionId') !== basedOnVersionId) throw badRequest('A selected suggestion does not belong to this version.');
        if (s.get('status') !== 'accepted') throw badRequest('Only accepted suggestions can be applied. Accept them first.');
        return { id: s.id, ...(s.data() as BoardDocumentSuggestion) };
      });
      const newBody = providedBody ?? applySuggestionsToBody(base!.bodyMarkdown, suggestions);
      if (newBody === base!.bodyMarkdown) throw badRequest('The new version is identical to the version it is based on.');
      const versionNumber = (doc.latestVersionNumber || base!.versionNumber) + 1;
      const verRef = boardCollection('lrs_board_document_versions').doc();
      const version = {
        ...newAuditFields(orgId, ctx.uid),
        documentId,
        versionNumber,
        bodyMarkdown: newBody,
        bodySha256: await bodyHash(newBody),
        changeSummary,
        status: 'draft',
        basedOnVersionId,
        adoptedByMotionId: null,
        importedBaseline: false,
      };
      tx.create(verRef, version);
      tx.update(boardDoc('lrs_board_documents', documentId), {
        workingVersionId: verRef.id,
        latestVersionNumber: versionNumber,
        ...(doc.currentVersionId ? {} : { status: 'draft' }),
        ...touchFields(ctx.uid),
      });
      await audit.log({ action: 'document.version.create', targetCollection: 'lrs_board_document_versions', targetId: verRef.id, summary: `Version ${versionNumber} of "${doc.title}" drafted${suggestions.length ? ` from ${suggestions.length} accepted suggestion(s)` : ''}.`, after: { ...version, bodyMarkdown: undefined } });
      audit.flush();
      return { versionId: verRef.id, versionNumber };
    });
    return json(req, result);
  }

  if (action === 'open-review') {
    const versionId = assertDocId(body.versionId, 'versionId');
    const title = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc, version } = await loadDocAndVersion(tx, documentId, versionId);
      if (!['draft', 'proposed'].includes(version!.status)) throw conflict('Only draft or proposed versions can be opened for review.');
      tx.update(boardDoc('lrs_board_documents', documentId), { status: 'in_review', ...touchFields(ctx.uid) });
      await audit.log({ action: 'document.review.open', targetCollection: 'lrs_board_documents', targetId: documentId, summary: `Version ${version!.versionNumber} of "${doc.title}" opened for board review.` });
      audit.flush();
      return doc.title;
    });
    const members = await activeMembers(orgId);
    await notify(orgId, recipientsFromMembers(members.filter((m) => m.uid !== ctx.uid)), {
      type: 'suggestion_added',
      title: `Review requested: ${title}`,
      body: 'A draft governance document is open for your suggested edits.',
      link: `/board/documents/${documentId}`,
    }, ctx.uid);
    return json(req, { opened: true });
  }

  if (action === 'propose') {
    const versionId = assertDocId(body.versionId, 'versionId');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc, version } = await loadDocAndVersion(tx, documentId, versionId);
      if (version!.status !== 'draft') throw conflict('Only a draft version can be proposed for adoption.');
      tx.update(boardDoc('lrs_board_document_versions', versionId), { status: 'proposed', ...touchFields(ctx.uid) });
      tx.update(boardDoc('lrs_board_documents', documentId), { status: 'pending_vote', workingVersionId: versionId, ...touchFields(ctx.uid) });
      await audit.log({ action: 'document.version.propose', targetCollection: 'lrs_board_document_versions', targetId: versionId, summary: `Version ${version!.versionNumber} of "${doc.title}" proposed for adoption.` });
      audit.flush();
    });
    return json(req, { proposed: true });
  }

  // Interim / off-portal adoption record (chair or admin). Formal adoption normally happens by motion (Phase 3).
  if (action === 'record-adoption') {
    const versionId = assertDocId(body.versionId, 'versionId');
    const adoptedAt = assertIsoDateOnly(body.adoptedAt, 'adoptedAt');
    const note = assertNonEmptyString(body.note, 'note', 1000);
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc, version } = await loadDocAndVersion(tx, documentId, versionId);
      if (!['draft', 'proposed'].includes(version!.status)) throw conflict('This version cannot be adopted.');
      stageAdoptVersion(tx, {
        documentId,
        doc,
        versionId,
        versionNumber: version!.versionNumber,
        adoptedByMotionId: null,
        adoptedAtIso: adoptedAt ? `${adoptedAt}T12:00:00Z` : undefined,
        actorUid: ctx.uid,
      });
      await audit.log({ action: 'document.version.adopt_recorded', targetCollection: 'lrs_board_document_versions', targetId: versionId, summary: `Adoption of "${doc.title}" v${version!.versionNumber} recorded without an in-portal motion. Note: ${note}` });
      audit.flush();
    });
    return json(req, { adopted: true });
  }

  if (action === 'request-signoff') {
    const { doc, signedUids } = await runBoardTransaction(async (tx) => {
      const { doc } = await loadDocAndVersion(tx, documentId);
      if (!doc.currentVersionId) throw conflict('This document has no adopted version to sign.');
      const signoffs = await tx.get(boardCollection('lrs_board_signoffs').where('organizationId', '==', orgId).where('versionId', '==', doc.currentVersionId));
      return { doc, signedUids: new Set(signoffs.docs.map((d) => d.get('uid') as string)) };
    });
    const members = (await activeMembers(orgId)).filter((m) => !signedUids.has(m.uid));
    await notify(orgId, recipientsFromMembers(members), {
      type: 'signoff_requested',
      title: `Sign-off requested: ${doc.title}`,
      body: `Please read and sign version ${doc.currentVersionNumber} of this governance document.`,
      link: `/board/documents/${documentId}`,
    }, ctx.uid);
    return json(req, { notified: members.length });
  }

  if (action === 'update-meta') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc } = await loadDocAndVersion(tx, documentId);
      const update: Record<string, unknown> = { ...touchFields(ctx.uid) };
      if (body.title !== undefined) update.title = assertNonEmptyString(body.title, 'title');
      if (body.policyNumber !== undefined) update.policyNumber = assertOptionalString(body.policyNumber, 'policyNumber', 40) || '';
      if (body.reviewCadenceMonths !== undefined) update.reviewCadenceMonths = assertInt(body.reviewCadenceMonths, 'reviewCadenceMonths', 1, 60);
      if (body.nextReviewDue !== undefined) update.nextReviewDue = assertIsoDateOnly(body.nextReviewDue, 'nextReviewDue') || '';
      tx.update(boardDoc('lrs_board_documents', documentId), update);
      await audit.log({ action: 'document.meta.update', targetCollection: 'lrs_board_documents', targetId: documentId, summary: `Details of "${doc.title}" updated.`, before: doc, after: { ...doc, ...update } });
      audit.flush();
    });
    return json(req, { updated: true });
  }

  if (action === 'attachment-upload-url') {
    const versionId = assertDocId(body.versionId, 'versionId');
    const fileName = assertNonEmptyString(body.fileName, 'fileName', 200);
    const contentType = assertNonEmptyString(body.contentType, 'contentType', 120).split(';')[0].toLowerCase();
    const ext = ALLOWED_ATTACHMENT_TYPES[contentType];
    if (!ext) throw badRequest('Only Word (.docx, .doc) and PDF (.pdf) files are supported.');
    const sizeBytes = assertInt(body.sizeBytes, 'sizeBytes', 1, MAX_ATTACHMENT_BYTES);
    await runBoardTransaction(async (tx) => {
      const { doc } = await loadDocAndVersion(tx, documentId, versionId);
      if (doc.status === 'retired') throw conflict('This document is retired.');
    });
    const storagePath = `lrs_board_docs/${orgId}/${documentId}/${versionId}/original.${ext}`;
    const expires = Date.now() + 15 * 60 * 1000;
    const [url] = await boardBucket().file(storagePath).getSignedUrl({
      version: 'v4',
      action: 'write',
      expires,
      contentType,
    });
    return json(req, { url, storagePath, contentType, fileName, expiresAt: new Date(expires).toISOString() });
  }

  if (action === 'attachment-confirm') {
    const versionId = assertDocId(body.versionId, 'versionId');
    const fileName = assertNonEmptyString(body.fileName, 'fileName', 200);
    const contentType = assertNonEmptyString(body.contentType, 'contentType', 120).split(';')[0].toLowerCase();
    if (!ALLOWED_ATTACHMENT_TYPES[contentType]) throw badRequest('Unsupported file type.');
    const storagePath = assertNonEmptyString(body.storagePath, 'storagePath', 300);
    const expectedPrefix = `lrs_board_docs/${orgId}/${documentId}/${versionId}/`;
    if (!storagePath.startsWith(expectedPrefix) || storagePath.includes('..')) {
      throw badRequest('Invalid attachment path.');
    }
    const file = boardBucket().file(storagePath);
    const [exists] = await file.exists();
    if (!exists) throw conflict('The file upload did not complete. Please try again.');
    const [metadata] = await file.getMetadata();
    const sizeBytes = Number(metadata.size || 0);
    if (sizeBytes <= 0 || sizeBytes > MAX_ATTACHMENT_BYTES) throw badRequest('Uploaded file size is invalid.');
    const attachment = {
      fileName,
      contentType,
      sizeBytes,
      storagePath,
      uploadedAt: Timestamp.now(),
      uploadedBy: ctx.uid,
    };
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc, version } = await loadDocAndVersion(tx, documentId, versionId);
      tx.update(boardDoc('lrs_board_document_versions', versionId), {
        attachment,
        ...touchFields(ctx.uid),
      });
      await audit.log({
        action: 'document.attachment.upload',
        targetCollection: 'lrs_board_document_versions',
        targetId: versionId,
        summary: `Attached "${fileName}" (${Math.max(1, Math.round(sizeBytes / 1024))} KB) to "${doc.title}" v${version!.versionNumber}.`,
      });
      audit.flush();
    });
    return json(req, { attachment });
  }

  if (action === 'attachment-download-url') {
    const versionId = assertDocId(body.versionId, 'versionId');
    const inline = body.inline === true;
    const { version } = await runBoardTransaction((tx) => loadDocAndVersion(tx, documentId, versionId));
    const att = version?.attachment;
    if (!att?.storagePath) throw notFound('This version does not have an attached file.');
    const safeFileName = att.fileName.replace(/["\\\r\n]/g, '_');
    const expires = Date.now() + 15 * 60 * 1000;
    const [url] = await boardBucket().file(att.storagePath).getSignedUrl({
      version: 'v4',
      action: 'read',
      expires,
      responseDisposition: `${inline ? 'inline' : 'attachment'}; filename="${safeFileName}"`,
      responseType: att.contentType,
    });
    return json(req, { url, fileName: att.fileName, contentType: att.contentType });
  }

  if (action === 'retire') {
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const { doc } = await loadDocAndVersion(tx, documentId);
      tx.update(boardDoc('lrs_board_documents', documentId), { status: 'retired', ...touchFields(ctx.uid) });
      await audit.log({ action: 'document.retire', targetCollection: 'lrs_board_documents', targetId: documentId, summary: `Document "${doc.title}" retired.` });
      audit.flush();
    });
    return json(req, { retired: true });
  }

  throw badRequest('Unknown action.');
});
