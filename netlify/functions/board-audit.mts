import { verifyAuditChain } from '../../src/shared/board/audit';
import type { BoardAuditEntry } from '../../src/shared/board/types';
import { OFFICERS, requireBoardAuth } from '../lib/board/auth';
import { boardCollection, serialize } from '../lib/board/firebaseAdmin';
import { badRequest, boardHandler, corsHeaders, getAction, getQuery, json } from '../lib/board/http';

function csvCell(v: unknown): string {
  const s = v === null || v === undefined ? '' : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** GET /api/board-audit?organizationId=lrs[&action=verify|export][&limit=&before=] — officers only. */
export default boardHandler(async (req) => {
  if (req.method !== 'GET') throw badRequest('Use GET.');
  const ctx = await requireBoardAuth(req, getQuery(req, 'organizationId'), { roles: OFFICERS });
  const action = getAction(req);
  const col = boardCollection('lrs_board_audit_log').where('organizationId', '==', ctx.organizationId);

  if (action === 'verify' || action === 'export') {
    const snap = await col.orderBy('sequence', 'asc').limit(20000).get();
    const entries = snap.docs.map((d) => d.data() as BoardAuditEntry);
    if (action === 'verify') {
      const result = await verifyAuditChain(entries);
      return json(req, result);
    }
    const from = getQuery(req, 'from');
    const to = getQuery(req, 'to');
    const rows = entries.filter((e) => (!from || e.atIso >= from) && (!to || e.atIso <= `${to}T23:59:59.999Z`));
    const header = ['sequence', 'atIso', 'actorEmail', 'actorRole', 'action', 'targetCollection', 'targetId', 'summary', 'beforeSha256', 'afterSha256', 'prevEntryHash', 'entryHash'];
    const csv = [header.join(','), ...rows.map((e) => header.map((h) => csvCell((e as unknown as Record<string, unknown>)[h])).join(','))].join('\n');
    return new Response(csv, {
      status: 200,
      headers: {
        ...corsHeaders(req),
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="board-audit-${ctx.organizationId}-${new Date().toISOString().slice(0, 10)}.csv"`,
      },
    });
  }

  const limit = Math.min(500, Math.max(1, Number(getQuery(req, 'limit') || 100)));
  const before = Number(getQuery(req, 'before') || 0);
  let q = col.orderBy('sequence', 'desc');
  if (before > 0) q = q.where('sequence', '<', before);
  const snap = await q.limit(limit).get();
  return json(req, serialize({ entries: snap.docs.map((d) => ({ id: d.id, ...d.data() })) }));
});
