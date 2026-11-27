import { assertDocId } from '../../src/shared/board/validate';
import type { BoardDocument, BoardDocumentVersion } from '../../src/shared/board/types';
import { displayName, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { attestationText } from '../lib/board/documents';
import { boardDoc, newAuditFields, runBoardTransaction, Timestamp } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getClientMeta, json, notFound, readJson } from '../lib/board/http';

/** POST /api/board-signoff { organizationId, documentId, versionId } — immutable individual attestation. */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { allowSuperAdminWithoutMembership: false });
  const documentId = assertDocId(body.documentId, 'documentId');
  const versionId = assertDocId(body.versionId, 'versionId');
  const orgId = ctx.organizationId;
  const signoffId = `${versionId}_${ctx.uid}`;

  const result = await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actorFromContext(ctx, meta));
    const [docSnap, verSnap, existing] = await Promise.all([
      tx.get(boardDoc('lrs_board_documents', documentId)),
      tx.get(boardDoc('lrs_board_document_versions', versionId)),
      tx.get(boardDoc('lrs_board_signoffs', signoffId)),
    ]);
    if (!docSnap.exists || docSnap.get('organizationId') !== orgId) throw notFound('Document not found.');
    if (!verSnap.exists || verSnap.get('documentId') !== documentId) throw notFound('Version not found.');
    if (existing.exists) throw conflict('You have already signed this version.');
    const doc = docSnap.data() as BoardDocument;
    const version = verSnap.data() as BoardDocumentVersion;
    if (version.status !== 'adopted' || doc.currentVersionId !== versionId) throw conflict('Only the currently adopted version can be signed.');

    const memberName = displayName(ctx);
    const text = attestationText({ memberName, title: doc.title, versionNumber: version.versionNumber, sha: version.bodySha256 });
    const signoff = {
      ...newAuditFields(orgId, ctx.uid),
      documentId,
      versionId,
      versionSha256: version.bodySha256,
      uid: ctx.uid,
      memberName,
      attestationText: text,
      signedAt: Timestamp.now(),
      userAgent: meta.userAgent,
      ipHash: meta.ipHash,
    };
    tx.create(boardDoc('lrs_board_signoffs', signoffId), signoff);
    await audit.log({ action: 'signoff.create', targetCollection: 'lrs_board_signoffs', targetId: signoffId, summary: `${memberName} signed "${doc.title}" v${version.versionNumber}.`, after: signoff });
    audit.flush();
    return { signoffId, attestationText: text };
  });
  return json(req, result);
});
