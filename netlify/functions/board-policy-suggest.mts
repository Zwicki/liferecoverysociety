import { assertDocId, assertOptionalString } from '../../src/shared/board/validate';
import type { BoardDocument, BoardDocumentVersion } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg } from '../lib/board/common';
import { boardBatch, boardCollection, boardDoc, newAuditFields, runBoardTransaction } from '../lib/board/firebaseAdmin';
import { generateJson, geminiConfigured, minutesModel } from '../lib/board/gemini';
import { badRequest, boardHandler, conflict, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { POLICY_SCHEMA, POLICY_SYSTEM, PROMPT_VERSIONS } from '../lib/board/prompts';

interface PolicySuggestionsRaw {
  suggestions: Array<{ anchorText: string; suggestedText: string; rationale: string; category: string; confidence: number; requiresLegalReview: boolean }>;
  overallNotes: string;
}

/** POST /api/board-policy-suggest { documentId, versionId, focus? } — AI suggested edits (officers). */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const orgId = ctx.organizationId;
  const documentId = assertDocId(body.documentId, 'documentId');
  const versionId = assertDocId(body.versionId, 'versionId');
  const focus = assertOptionalString(body.focus, 'focus', 500);
  const org = await getOrg(orgId);
  if (org.ai?.enabled === false) throw conflict('AI features are turned off in board settings.');
  if (!geminiConfigured()) throw conflict('AI is not configured yet (GEMINI_API_KEY missing).');

  const [docSnap, verSnap] = await Promise.all([boardDoc('lrs_board_documents', documentId).get(), boardDoc('lrs_board_document_versions', versionId).get()]);
  if (!docSnap.exists || docSnap.get('organizationId') !== orgId) throw notFound('Document not found.');
  if (!verSnap.exists || verSnap.get('documentId') !== documentId) throw notFound('Version not found.');
  const doc = docSnap.data() as BoardDocument;
  const version = verSnap.data() as BoardDocumentVersion;
  if (!['draft', 'proposed', 'adopted'].includes(version.status)) throw conflict('AI suggestions are only available for current versions.');

  const result = await generateJson<PolicySuggestionsRaw>({
    model: minutesModel(),
    system: POLICY_SYSTEM,
    user: JSON.stringify({ docType: doc.docType, title: doc.title, versionNumber: version.versionNumber, focus: focus || null, body: version.bodyMarkdown }),
    schema: POLICY_SCHEMA,
  });

  // Keep only suggestions whose anchor occurs EXACTLY once in the body.
  const valid = (Array.isArray(result.data.suggestions) ? result.data.suggestions : [])
    .slice(0, 15)
    .map((s) => {
      const anchor = typeof s.anchorText === 'string' ? s.anchorText : '';
      const first = anchor ? version.bodyMarkdown.indexOf(anchor) : -1;
      if (first < 0 || version.bodyMarkdown.indexOf(anchor, first + 1) >= 0) return null;
      if (typeof s.suggestedText !== 'string' || s.suggestedText === anchor) return null;
      return { ...s, startOffset: first, endOffset: first + anchor.length };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  const batch = boardBatch();
  for (const s of valid) {
    batch.set(boardCollection('lrs_board_document_suggestions').doc(), {
      ...newAuditFields(orgId, 'system:ai'),
      documentId,
      versionId,
      authorUid: 'system:ai',
      authorName: 'AI assistant',
      anchorText: s.anchorText,
      startOffset: s.startOffset,
      endOffset: s.endOffset,
      suggestedText: s.suggestedText.slice(0, 20000),
      rationale: String(s.rationale || '').slice(0, 2000),
      status: 'open',
      aiGenerated: true,
      aiCategory: s.category,
      requiresLegalReview: s.requiresLegalReview === true,
    });
  }
  await batch.commit();
  await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actorFromContext(ctx, meta));
    await audit.log({ action: 'suggestion.ai_generate', targetCollection: 'lrs_board_document_versions', targetId: versionId, summary: `AI (${PROMPT_VERSIONS.policy}, ${result.model}) proposed ${valid.length} edit(s) to "${doc.title}" v${version.versionNumber}.` });
    audit.flush();
  });
  return json(req, { added: valid.length, dropped: (result.data.suggestions?.length || 0) - valid.length, overallNotes: result.data.overallNotes || '' });
});
