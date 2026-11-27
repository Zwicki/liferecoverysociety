import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Download, RefreshCw } from 'lucide-react';
import { boardFetch } from '../api';
import type { BoardAuditEntry } from '../../shared/board/types';
import { Alert, Button, Card, fmtDate, inputCls, PageHeader, Spinner, useAction } from '../components/ui';

export const AuditLogPage: React.FC = () => {
  const [entries, setEntries] = useState<BoardAuditEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState('');
  const [verify, setVerify] = useState<{ valid: boolean; checked: number; brokenAtSequence?: number; reason?: string } | null>(null);
  const act = useAction();

  const load = useCallback(async (before?: number) => {
    setLoading(true);
    try {
      const r = await boardFetch<{ entries: BoardAuditEntry[] }>(`board-audit?limit=200${before ? `&before=${before}` : ''}`);
      setEntries((prev) => (before ? [...prev, ...r.entries] : r.entries));
    } catch (err) {
      act.setError((err as Error).message);
    } finally {
      setLoading(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => void load(), [load]);

  const shown = entries.filter((e) => !filter || `${e.action} ${e.actorEmail} ${e.summary}`.toLowerCase().includes(filter.toLowerCase()));

  const exportCsv = () =>
    act.run(async () => {
      const res = await boardFetch<Response>('board-audit?action=export', { raw: true });
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `board-audit-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    });

  return (
    <div className="space-y-4">
      <PageHeader
        title="Audit Trail"
        subtitle="Permanent, tamper-evident record of every governance action (hash-chained)."
        actions={
          <>
            <Button variant="secondary" loading={act.busy} onClick={() => act.run(async () => setVerify(await boardFetch('board-audit?action=verify')))}><ShieldCheck className="w-4 h-4" /> Verify chain</Button>
            <Button variant="secondary" onClick={exportCsv}><Download className="w-4 h-4" /> Export CSV</Button>
            <Button variant="ghost" onClick={() => void load()}><RefreshCw className="w-4 h-4" /></Button>
          </>
        }
      />
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {verify && (
        <Alert kind={verify.valid ? 'success' : 'error'} onClose={() => setVerify(null)}>
          {verify.valid
            ? `Chain verified: all ${verify.checked} entries are intact and in order.`
            : `Chain BROKEN at entry #${verify.brokenAtSequence}: ${verify.reason}. Investigate immediately.`}
        </Alert>
      )}
      <Card>
        <input className={`${inputCls} mb-3`} placeholder="Filter by action, person, or text…" value={filter} onChange={(e) => setFilter(e.target.value)} />
        {loading && entries.length === 0 ? <Spinner /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="text-slate-400 text-left"><tr><th className="py-2 pr-2">#</th><th className="pr-2">When</th><th className="pr-2">Who</th><th className="pr-2">Action</th><th>Summary</th></tr></thead>
              <tbody className="divide-y divide-slate-800">
                {shown.map((e) => (
                  <tr key={e.sequence} className="align-top">
                    <td className="py-2 pr-2 text-slate-500">{e.sequence}</td>
                    <td className="pr-2 whitespace-nowrap text-slate-400">{fmtDate(e.atIso, true)}</td>
                    <td className="pr-2 text-slate-300">{e.actorEmail}<div className="text-slate-600">{e.actorRole}</div></td>
                    <td className="pr-2 font-mono text-amber-300">{e.action}</td>
                    <td className="text-slate-300">{e.summary}<div className="text-slate-600 font-mono">#{e.entryHash.slice(0, 10)}</div></td>
                  </tr>
                ))}
              </tbody>
            </table>
            {entries.length > 0 && entries.length % 200 === 0 && (
              <Button variant="ghost" className="mt-3" loading={loading} onClick={() => void load(entries[entries.length - 1].sequence)}>Load older entries</Button>
            )}
          </div>
        )}
      </Card>
    </div>
  );
};
