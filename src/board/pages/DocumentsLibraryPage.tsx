import React, { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Plus, Search } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection } from '../hooks/useOrgQuery';
import { DOC_TYPES, DOC_TYPE_LABELS, type DocType } from '../../shared/board/constants';
import type { BoardDocument } from '../../shared/board/types';
import { Alert, Badge, Button, Card, EmptyState, Field, inputCls, Modal, PageHeader, Spinner, useAction } from '../components/ui';
import { DocumentBodyEditor } from '../components/DocumentBodyEditor';
import { uploadDocumentAttachment } from '../utils/wordImport';

const STATUS_COLOR: Record<BoardDocument['status'], 'green' | 'amber' | 'blue' | 'slate' | 'purple'> = {
  adopted: 'green',
  draft: 'slate',
  in_review: 'blue',
  pending_vote: 'amber',
  retired: 'slate',
};

export const DocumentsLibraryPage: React.FC = () => {
  const { isOfficer } = useBoardSession();
  const docs = useOrgCollection<BoardDocument>('lrs_board_documents');
  const [q, setQ] = useState('');
  const [type, setType] = useState<DocType | 'all'>('all');
  const [showRetired, setShowRetired] = useState(false);
  const [open, setOpen] = useState(false);
  const nav = useNavigate();
  const act = useAction();
  const [form, setForm] = useState({
    docType: 'policy' as DocType,
    title: '',
    policyNumber: '',
    initialBody: '',
    importedBaseline: true,
    adoptedAt: '',
    reviewCadenceMonths: 12,
  });
  const [stagedFile, setStagedFile] = useState<File | null>(null);

  const filtered = useMemo(
    () =>
      docs.data
        .filter((d) => (showRetired ? true : d.status !== 'retired'))
        .filter((d) => type === 'all' || d.docType === type)
        .filter((d) => !q || `${d.title} ${d.policyNumber || ''}`.toLowerCase().includes(q.toLowerCase()))
        .sort((a, b) => a.title.localeCompare(b.title)),
    [docs.data, q, type, showRetired]
  );

  return (
    <div>
      <PageHeader
        title="Bylaws & Policies"
        subtitle="Version-controlled governance library with suggested edits, review reminders, and member sign-off."
        actions={isOfficer && <Button onClick={() => setOpen(true)}><Plus className="w-4 h-4" /> Add document</Button>}
      />
      <Card>
        <div className="flex flex-wrap gap-2 mb-4">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 absolute left-3 top-2.5 text-slate-500" />
            <input className={`${inputCls} pl-9`} placeholder="Search documents…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <select className={`${inputCls} w-auto`} value={type} onChange={(e) => setType(e.target.value as DocType | 'all')}>
            <option value="all">All types</option>
            {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABELS[t]}</option>)}
          </select>
          <label className="flex items-center gap-2 text-xs text-slate-400"><input type="checkbox" checked={showRetired} onChange={(e) => setShowRetired(e.target.checked)} /> Show retired</label>
        </div>
        {docs.loading ? <Spinner /> : docs.error ? <Alert kind="error">{docs.error}</Alert> : filtered.length === 0 ? (
          <EmptyState title="No documents yet.">{isOfficer ? 'Add your bylaws and policies to get started.' : 'Officers will add governance documents here.'}</EmptyState>
        ) : (
          <ul className="divide-y divide-slate-800">
            {filtered.map((d) => (
              <li key={d.id}>
                <Link to={`/board/documents/${d.id}`} className="flex items-center justify-between gap-3 py-3 hover:bg-slate-800/40 px-2 rounded-lg">
                  <div>
                    <div className="text-white font-medium">{d.policyNumber ? `${d.policyNumber} · ` : ''}{d.title}</div>
                    <div className="text-xs text-slate-500">{DOC_TYPE_LABELS[d.docType]}{d.currentVersionNumber ? ` · adopted v${d.currentVersionNumber}` : ''}{d.nextReviewDue ? ` · review due ${d.nextReviewDue}` : ''}</div>
                  </div>
                  <Badge color={STATUS_COLOR[d.status]}>{d.status.replace('_', ' ')}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Modal open={open} title="Add governance document" onClose={() => setOpen(false)} wide>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            const r = await boardFetch<{ documentId: string; versionId: string }>('board-documents?action=create', {
              body: { ...form, adoptedAt: form.importedBaseline ? form.adoptedAt : undefined, policyNumber: form.policyNumber || undefined },
            });
            if (stagedFile) {
              await uploadDocumentAttachment({ documentId: r.documentId, versionId: r.versionId, file: stagedFile });
            }
            setStagedFile(null);
            setOpen(false);
            nav(`/board/documents/${r.documentId}`);
          });
        }}>
          {act.error && <Alert kind="error">{act.error}</Alert>}
          <div className="grid sm:grid-cols-3 gap-3">
            <Field label="Type">
              <select className={inputCls} value={form.docType} onChange={(e) => setForm({ ...form, docType: e.target.value as DocType })}>
                {DOC_TYPES.map((t) => <option key={t} value={t}>{DOC_TYPE_LABELS[t]}</option>)}
              </select>
            </Field>
            <Field label="Policy number (optional)"><input className={inputCls} value={form.policyNumber} onChange={(e) => setForm({ ...form, policyNumber: e.target.value })} /></Field>
            <Field label="Review every (months)"><input type="number" min={1} max={60} className={inputCls} value={form.reviewCadenceMonths} onChange={(e) => setForm({ ...form, reviewCadenceMonths: Number(e.target.value) })} /></Field>
          </div>
          <Field label="Title"><input className={inputCls} required value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></Field>
          <Field label="Document file & formatted text">
            <DocumentBodyEditor
              value={form.initialBody}
              onChange={(initialBody) => setForm((f) => ({ ...f, initialBody }))}
              stagedFile={stagedFile}
              onStagedFileChange={setStagedFile}
              onSuggestedTitle={(suggested) => setForm((f) => (f.title.trim() ? f : { ...f, title: suggested }))}
            />
          </Field>
          <label className="flex items-center gap-2 text-sm text-slate-300">
            <input type="checkbox" checked={form.importedBaseline} onChange={(e) => setForm({ ...form, importedBaseline: e.target.checked })} />
            This document is already adopted (import as the current official version)
          </label>
          {form.importedBaseline && (
            <Field label="Original adoption date"><input type="date" required className={inputCls} value={form.adoptedAt} onChange={(e) => setForm({ ...form, adoptedAt: e.target.value })} /></Field>
          )}
          <Button type="submit" loading={act.busy}>{stagedFile ? 'Save document & attach file' : 'Save document'}</Button>
        </form>
      </Modal>
    </div>
  );
};
