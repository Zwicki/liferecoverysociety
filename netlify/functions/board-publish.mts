import { assertDocId, assertEnum, assertNonEmptyString, assertOptionalString, MAX_TEXT } from '../../src/shared/board/validate';
import { sha256Hex } from '../../src/shared/board/hash';
import { toMillis } from '../../src/shared/board/quorum';
import type { BoardDocument, BoardDocumentVersion, BoardMinutes, BoardMotion, SensitiveTermEntry } from '../../src/shared/board/types';
import { CHAIR_OR_ADMIN, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg, governanceOf } from '../lib/board/common';
import { boardCollection, boardDoc, newAuditFields, runBoardTransaction, Timestamp, touchFields } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, conflict, getAction, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { containsRedactionMarker, redactText } from '../lib/board/redaction';

/** Publish/unpublish approved minutes or adopted policies to the public transparency page (chair/admin). */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const action = getAction(req);
  const body = await readJson(req, 600_000);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: CHAIR_OR_ADMIN, requireVerifiedEmail: true });
  const actor = actorFromContext(ctx, meta);
  const orgId = ctx.organizationId;

  if (action === 'publish') {
    const sourceCollection = assertEnum(body.sourceCollection, 'sourceCollection', ['lrs_board_minutes', 'lrs_board_document_versions'] as const);
    const sourceId = assertDocId(body.sourceId, 'sourceId');
    const title = assertNonEmptyString(body.title, 'title');
    const publicSummary = assertOptionalString(body.publicSummary, 'publicSummary', 4000);
    const includeFullText = body.includeFullText !== false;
    const authorizedByMotionId = body.authorizedByMotionId ? assertDocId(body.authorizedByMotionId, 'authorizedByMotionId') : undefined;
    const org = await getOrg(orgId);
    const gov = governanceOf(org);
    const termsSnap = await boardDoc('lrs_board_sensitive_terms', orgId).get();
    const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];

    const publicItemId = await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const srcSnap = await tx.get(boardDoc(sourceCollection, sourceId));
      if (!srcSnap.exists || srcSnap.get('organizationId') !== orgId) throw notFound('Source record not found.');
      if (gov.publishRequiresMotion) {
        if (!authorizedByMotionId) throw conflict('Board settings require a passed "publish" motion before publishing.');
        const mSnap = await tx.get(boardDoc('lrs_board_motions', authorizedByMotionId));
        const mm = mSnap.data() as BoardMotion | undefined;
        if (!mm || mm.organizationId !== orgId || mm.motionType !== 'publish_item' || mm.result !== 'passed' || mm.linkedPublicSourceId !== sourceId) {
          throw conflict('The authorizing motion must be a passed "publish" motion linked to this item.');
        }
      }

      let item: Record<string, unknown>;
      if (sourceCollection === 'lrs_board_minutes') {
        const m = srcSnap.data() as BoardMinutes;
        if (m.status !== 'approved') throw conflict('Only approved minutes can be published.');
        if (m.isPublished) throw conflict('These minutes are already published.');
        const bodyMd = includeFullText ? redactText(m.publicBodyMarkdown || '', terms).text : '';
        const summary = publicSummary ? redactText(publicSummary, terms).text : m.publicSummary ? redactText(m.publicSummary, terms).text : '';
        if (containsRedactionMarker(bodyMd) || containsRedactionMarker(summary)) {
          throw conflict('The public text still contains redaction markers. Rewrite those passages in the minutes (or publish the summary only) before publishing.');
        }
        if (!bodyMd && !summary) throw badRequest('Provide a public summary or include the full public minutes.');
        item = {
          itemType: includeFullText ? 'minutes' : 'summary',
          title,
          meetingDate: m.body.header.date,
          ...(summary ? { summary } : {}),
          bodyMarkdown: bodyMd,
          sourceCollection,
          sourceId,
          sourceSha256: m.approval?.sha256 || (await sha256Hex(m.bodyMarkdown)),
        };
        tx.update(srcSnap.ref, { isPublished: true, ...(publicSummary ? { publicSummary } : {}), ...touchFields(ctx.uid) });
      } else {
        const v = srcSnap.data() as BoardDocumentVersion;
        if (v.status !== 'adopted') throw conflict('Only adopted policy versions can be published.');
        const dSnap = await tx.get(boardDoc('lrs_board_documents', v.documentId));
        const d = dSnap.data() as BoardDocument;
        const bodyMd = redactText(v.bodyMarkdown, terms).text;
        if (containsRedactionMarker(bodyMd)) throw conflict('This policy text contains private details that would be redacted. Edit the policy before publishing.');
        item = {
          itemType: 'policy',
          title,
          docType: d.docType,
          meetingDate: (v.effectiveDate || new Date(toMillis(v.adoptedAt) || Date.now()).toISOString()).slice(0, 10),
          ...(publicSummary ? { summary: publicSummary } : {}),
          bodyMarkdown: bodyMd,
          sourceCollection,
          sourceId,
          sourceSha256: v.bodySha256,
        };
        tx.update(dSnap.ref, { isPublic: true, ...touchFields(ctx.uid) });
      }
      const ref = boardCollection('lrs_board_public_items').doc();
      tx.create(ref, {
        ...newAuditFields(orgId, ctx.uid),
        ...item,
        ...(authorizedByMotionId ? { authorizedByMotionId } : {}),
        isPublished: true,
        publishedAt: Timestamp.now(),
        publishedBy: ctx.uid,
      });
      if (sourceCollection === 'lrs_board_minutes') tx.update(srcSnap.ref, { publishedItemId: ref.id });
      else tx.update(boardDoc('lrs_board_documents', (srcSnap.data() as BoardDocumentVersion).documentId), { publishedItemId: ref.id });
      await audit.log({ action: 'public.publish', targetCollection: 'lrs_board_public_items', targetId: ref.id, summary: `Published "${title}" to the transparency page.` });
      audit.flush();
      return ref.id;
    });
    return json(req, { publicItemId });
  }

  if (action === 'unpublish') {
    const publicItemId = assertDocId(body.publicItemId, 'publicItemId');
    await runBoardTransaction(async (tx) => {
      const audit = await openAudit(tx, orgId, actor);
      const ref = boardDoc('lrs_board_public_items', publicItemId);
      const snap = await tx.get(ref);
      if (!snap.exists || snap.get('organizationId') !== orgId) throw notFound('Public item not found.');
      if (!snap.get('isPublished')) throw conflict('Already unpublished.');
      const srcRef = boardDoc(snap.get('sourceCollection'), snap.get('sourceId'));
      const src = await tx.get(srcRef);
      tx.update(ref, { isPublished: false, unpublishedAt: Timestamp.now(), unpublishedBy: ctx.uid, ...touchFields(ctx.uid) });
      if (src.exists && snap.get('sourceCollection') === 'lrs_board_minutes') tx.update(srcRef, { isPublished: false, ...touchFields(ctx.uid) });
      await audit.log({ action: 'public.unpublish', targetCollection: 'lrs_board_public_items', targetId: publicItemId, summary: `Unpublished "${snap.get('title')}".` });
      audit.flush();
    });
    return json(req, { unpublished: true });
  }

  throw badRequest('Unknown action.');
});
