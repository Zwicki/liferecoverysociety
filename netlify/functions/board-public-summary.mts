import { assertDocId } from '../../src/shared/board/validate';
import type { BoardMinutes, SensitiveTermEntry } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { actorFromContext, openAudit } from '../lib/board/audit';
import { getOrg } from '../lib/board/common';
import { boardDoc, runBoardTransaction, touchFields } from '../lib/board/firebaseAdmin';
import { fastModel, generateJson, geminiConfigured } from '../lib/board/gemini';
import { badRequest, boardHandler, conflict, getClientMeta, json, notFound, readJson } from '../lib/board/http';
import { PROMPT_VERSIONS, PUBLIC_SUMMARY_SCHEMA, PUBLIC_SUMMARY_SYSTEM } from '../lib/board/prompts';
import { redactText } from '../lib/board/redaction';

/** POST /api/board-public-summary { minutesId } — AI drafts a plain-language public summary of APPROVED minutes (officers). */
export default boardHandler(async (req, { ip }) => {
  if (req.method !== 'POST') throw badRequest('Use POST.');
  const body = await readJson(req);
  const meta = await getClientMeta(req, ip);
  const ctx = await requireBoardAuth(req, body.organizationId, { roles: OFFICERS });
  const orgId = ctx.organizationId;
  const minutesId = assertDocId(body.minutesId, 'minutesId');
  const org = await getOrg(orgId);
  if (org.ai?.enabled === false) throw conflict('AI features are turned off in board settings.');
  if (!geminiConfigured()) throw conflict('AI is not configured yet (GEMINI_API_KEY missing). Write the summary manually.');

  const [mSnap, termsSnap] = await Promise.all([boardDoc('lrs_board_minutes', minutesId).get(), boardDoc('lrs_board_sensitive_terms', orgId).get()]);
  if (!mSnap.exists || mSnap.get('organizationId') !== orgId) throw notFound('Minutes not found.');
  const m = mSnap.data() as BoardMinutes;
  if (m.status !== 'approved') throw conflict('Only approved minutes can be summarized for the public.');
  const terms = ((termsSnap.exists ? termsSnap.get('terms') : []) || []) as SensitiveTermEntry[];
  const publicMd = redactText(m.publicBodyMarkdown || '', terms).text;

  const r = await generateJson<{ summary: string; flags?: string[] }>({
    model: fastModel(),
    system: PUBLIC_SUMMARY_SYSTEM,
    user: JSON.stringify({ publicMinutesMarkdown: publicMd, meetingDate: m.body.header.date }),
    schema: PUBLIC_SUMMARY_SCHEMA,
  });
  const summary = redactText(String(r.data.summary || ''), terms).text.slice(0, 4000);
  await runBoardTransaction(async (tx) => {
    const audit = await openAudit(tx, orgId, actorFromContext(ctx, meta));
    const fresh = await tx.get(boardDoc('lrs_board_minutes', minutesId));
    if (!fresh.exists) throw notFound('Minutes not found.');
    tx.update(fresh.ref, { publicSummary: summary, ...touchFields(ctx.uid) });
    await audit.log({ action: 'minutes.public_summary.ai', targetCollection: 'lrs_board_minutes', targetId: minutesId, summary: `AI public summary drafted (${PROMPT_VERSIONS.publicSummary}, ${r.model}).` });
    audit.flush();
  });
  return json(req, { summary, flags: Array.isArray(r.data.flags) ? r.data.flags : [] });
});
