import React, { useMemo, useState } from 'react';
import { Globe, EyeOff, Sparkles, ExternalLink } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import type { BoardDocument, BoardMinutes, BoardPublicItem } from '../../shared/board/types';
import { SimpleMarkdown } from '../../components/common/SimpleMarkdown';
import { Alert, Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, PageHeader, Spinner, useAction } from '../components/ui';

type Candidate = { kind: 'minutes'; m: BoardMinutes & { id: string } } | { kind: 'policy'; d: BoardDocument & { id: string } };

export const PublishPage: React.FC = () => {
  const { isChairOrAdmin, isOfficer, session } = useBoardSession();
  const minutes = useOrgCollection<BoardMinutes>('lrs_board_minutes', { filters: [['status', 'approved']] });
  const docs = useOrgCollection<BoardDocument>('lrs_board_documents', { filters: [['status', 'adopted']] });
  const items = useOrgCollection<BoardPublicItem>('lrs_board_public_items', { filters: [['isPublished', true]] });
  const [pick, setPick] = useState<Candidate | null>(null);
  const [title, setTitle] = useState('');
  const [summary, setSummary] = useState('');
  const [fullText, setFullText] = useState(true);
  const [motionId, setMotionId] = useState('');
  const act = useAction();
  const publishedSources = useMemo(() => new Set(items.data.map((i) => i.sourceId)), [items.data]);

  if (!isOfficer) return <Alert kind="error">Officers only.</Alert>;
  const openFor = (c: Candidate) => {
    setPick(c);
    if (c.kind === 'minutes') {
      setTitle(`${c.m.body.header.meetingTitle} — ${c.m.body.header.date}`);
      setSummary(c.m.publicSummary || '');
      setFullText(true);
    } else {
      setTitle(c.d.title);
      setSummary('');
    }
  };

  return (
    <div className="space-y-4">
      <PageHeader title="Transparency page" subtitle="Choose what donors and grant reviewers can see at liferecoverysociety.org/transparency." actions={<a href="/transparency" target="_blank" rel="noreferrer"><Button variant="secondary"><ExternalLink className="w-4 h-4" /> View public page</Button></a>} />
      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}
      {!isChairOrAdmin && <Alert kind="info">Only the board chair or an admin can publish or unpublish.</Alert>}

      <Card title="Currently published">
        {items.loading ? <Spinner /> : items.data.length === 0 ? <EmptyState title="Nothing published yet." /> : (
          <ul className="divide-y divide-slate-800">
            {items.data.map((i) => (
              <li key={i.id} className="py-2 flex items-center justify-between gap-2">
                <div><span className="text-sm text-white">{i.title}</span> <Badge>{i.itemType}</Badge><div className="text-xs text-slate-500">Published {fmtDate(i.publishedAt as string)}</div></div>
                {isChairOrAdmin && <Button size="sm" variant="ghost" loading={act.busy} onClick={() => { if (confirm('Remove this from the public page?')) void act.run(() => boardFetch('board-publish?action=unpublish', { body: { publicItemId: i.id } }), 'Unpublished.'); }}><EyeOff className="w-3.5 h-3.5" /> Unpublish</Button>}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <div className="grid md:grid-cols-2 gap-4">
        <Card title="Approved minutes">
          {minutes.data.filter((m) => !publishedSources.has(m.id)).length === 0 ? <p className="text-sm text-slate-500">No unpublished approved minutes.</p> : (
            <ul className="space-y-2">
              {minutes.data.filter((m) => !publishedSources.has(m.id)).map((m) => (
                <li key={m.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-200">{m.body.header.meetingTitle} ({m.body.header.date})</span>
                  {isChairOrAdmin && <Button size="sm" onClick={() => openFor({ kind: 'minutes', m })}><Globe className="w-3.5 h-3.5" /> Publish…</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
        <Card title="Adopted policies">
          {docs.data.filter((d) => d.currentVersionId && !publishedSources.has(d.currentVersionId)).length === 0 ? <p className="text-sm text-slate-500">No unpublished adopted policies.</p> : (
            <ul className="space-y-2">
              {docs.data.filter((d) => d.currentVersionId && !publishedSources.has(d.currentVersionId)).map((d) => (
                <li key={d.id} className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-200">{d.title} (v{d.currentVersionNumber})</span>
                  {isChairOrAdmin && <Button size="sm" onClick={() => openFor({ kind: 'policy', d })}><Globe className="w-3.5 h-3.5" /> Publish…</Button>}
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      <Modal open={Boolean(pick)} title="Publish to the transparency page" onClose={() => setPick(null)} wide>
        {pick && (
          <div className="space-y-3">
            <Alert kind="warning">Anyone on the internet will be able to read this. Closed-session content is automatically excluded, and publishing is blocked if any redaction markers remain.</Alert>
            <Field label="Public title"><input className={inputCls} value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
            <Field label="Plain-language summary (recommended)">
              <textarea className={`${inputCls} h-32`} value={summary} onChange={(e) => setSummary(e.target.value)} />
            </Field>
            {pick.kind === 'minutes' && session?.org?.ai.enabled && (
              <Button size="sm" variant="secondary" loading={act.busy} onClick={() => act.run(async () => { const r = await boardFetch<{ summary: string }>('board-public-summary', { body: { minutesId: pick.m.id } }); setSummary(r.summary); }, 'AI summary drafted — review and edit before publishing.')}><Sparkles className="w-3.5 h-3.5" /> Draft summary with AI</Button>
            )}
            {pick.kind === 'minutes' && (
              <>
                <label className="flex items-center gap-2 text-sm text-slate-300"><input type="checkbox" checked={fullText} onChange={(e) => setFullText(e.target.checked)} /> Also publish the full public minutes (executive sessions and guest names removed)</label>
                {fullText && <div className="max-h-64 overflow-y-auto bg-slate-950 border border-slate-800 rounded p-3"><SimpleMarkdown text={pick.m.publicBodyMarkdown || ''} className="text-xs text-slate-300" /></div>}
              </>
            )}
            {session?.org?.governance.publishRequiresMotion && <Field label="Authorizing motion ID (required by board settings)"><input className={inputCls} value={motionId} onChange={(e) => setMotionId(e.target.value)} /></Field>}
            <Button loading={act.busy} onClick={() => act.run(async () => {
              await boardFetch('board-publish?action=publish', {
                body: {
                  sourceCollection: pick.kind === 'minutes' ? 'lrs_board_minutes' : 'lrs_board_document_versions',
                  sourceId: pick.kind === 'minutes' ? pick.m.id : pick.d.currentVersionId,
                  title,
                  publicSummary: summary || undefined,
                  includeFullText: pick.kind === 'minutes' ? fullText : true,
                  authorizedByMotionId: motionId || undefined,
                },
              });
              setPick(null);
            }, 'Published. It will appear on the public page within 5 minutes.')}><Globe className="w-4 h-4" /> Publish</Button>
          </div>
        )}
      </Modal>
    </div>
  );
};
