import React, { useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { diffWords } from 'diff';
import { ArrowLeft, Download, ExternalLink, Eye, FileSignature, FileText, GitCompare, MessageSquarePlus, Paperclip, Sparkles, CheckCircle2, XCircle } from 'lucide-react';
import { boardFetch } from '../api';
import { useBoardSession } from '../hooks/useBoardSession';
import { useOrgCollection, useOrgDoc } from '../hooks/useOrgQuery';
import { DOC_TYPE_LABELS } from '../../shared/board/constants';
import type { BoardDocument, BoardDocumentSuggestion, BoardDocumentVersion, BoardMember, BoardSignoff } from '../../shared/board/types';
import { SimpleMarkdown } from '../../components/common/SimpleMarkdown';
import { DocumentBodyEditor } from '../components/DocumentBodyEditor';
import { formatFileSize, openDocumentAttachment, PDF_MIME, uploadDocumentAttachment } from '../utils/wordImport';
import { Alert, Badge, Button, Card, EmptyState, Field, fmtDate, inputCls, Modal, Spinner, useAction } from '../components/ui';

const VERSION_COLOR = { adopted: 'green', draft: 'slate', proposed: 'amber', superseded: 'slate' } as const;

const Redline: React.FC<{ from: string; to: string }> = ({ from, to }) => {
  const parts = useMemo(() => diffWords(from, to), [from, to]);
  return (
    <div className="whitespace-pre-wrap text-sm leading-relaxed font-serif text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-4 max-h-[60vh] overflow-y-auto">
      {parts.map((p, i) =>
        p.added ? <ins key={i} className="bg-emerald-500/20 text-emerald-200 no-underline">{p.value}</ins>
        : p.removed ? <del key={i} className="bg-red-500/20 text-red-300">{p.value}</del>
        : <span key={i}>{p.value}</span>
      )}
    </div>
  );
};

export const DocumentDetailPage: React.FC = () => {
  const { documentId } = useParams();
  const { session, isOfficer, isChairOrAdmin } = useBoardSession();
  const doc = useOrgDoc<BoardDocument>('lrs_board_documents', documentId);
  const versions = useOrgCollection<BoardDocumentVersion>('lrs_board_document_versions', { filters: [['documentId', documentId]], enabled: Boolean(documentId) });
  const suggestions = useOrgCollection<BoardDocumentSuggestion>('lrs_board_document_suggestions', { filters: [['documentId', documentId]], enabled: Boolean(documentId) });
  const members = useOrgCollection<BoardMember>('lrs_board_members', { filters: [['status', 'active']] });
  const sortedVersions = useMemo(() => [...versions.data].sort((a, b) => b.versionNumber - a.versionNumber), [versions.data]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = sortedVersions.find((v) => v.id === selectedId) || sortedVersions.find((v) => v.id === doc.data?.workingVersionId) || sortedVersions.find((v) => v.id === doc.data?.currentVersionId) || sortedVersions[0];
  const signoffs = useOrgCollection<BoardSignoff>('lrs_board_signoffs', { filters: [['versionId', doc.data?.currentVersionId || '__none__']], enabled: Boolean(doc.data?.currentVersionId) });

  const textRef = useRef<HTMLDivElement>(null);
  const attachInputRef = useRef<HTMLInputElement>(null);
  const [viewMode, setViewMode] = useState<'formatted' | 'suggest'>('formatted');
  const [selection, setSelection] = useState<{ text: string; start: number; end: number } | null>(null);
  const [suggestOpen, setSuggestOpen] = useState(false);
  const [suggestForm, setSuggestForm] = useState({ suggestedText: '', rationale: '' });
  const [compareTo, setCompareTo] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorBody, setEditorBody] = useState('');
  const [editorSummary, setEditorSummary] = useState('');
  const [editorFile, setEditorFile] = useState<File | null>(null);
  const [signOpen, setSignOpen] = useState(false);
  const [adoptOpen, setAdoptOpen] = useState(false);
  const [adoptForm, setAdoptForm] = useState({ adoptedAt: new Date().toISOString().slice(0, 10), note: '' });
  const [checkedSuggestions, setCheckedSuggestions] = useState<Set<string>>(new Set());
  const act = useAction();

  if (doc.loading || versions.loading) return <Spinner />;
  if (!doc.data) return <Alert kind="error">{doc.error || 'Document not found.'}</Alert>;
  const d = doc.data;
  const versionSuggestions = suggestions.data.filter((s) => s.versionId === selected?.id).sort((a, b) => a.startOffset - b.startOffset);
  const mySigned = signoffs.data.some((s) => s.uid === session?.user.uid);
  const signedUids = new Set(signoffs.data.map((s) => s.uid));
  const compareVersion = sortedVersions.find((v) => v.id === compareTo);
  const post = (action: string, body: Record<string, unknown>, msg: string) => act.run(() => boardFetch(`board-documents?action=${action}`, { body: { documentId, ...body } }), msg);

  const captureSelection = () => {
    const sel = window.getSelection();
    const el = textRef.current;
    if (!sel || sel.rangeCount === 0 || !el || sel.isCollapsed) return setSelection(null);
    const range = sel.getRangeAt(0);
    if (!el.contains(range.commonAncestorContainer)) return setSelection(null);
    const pre = range.cloneRange();
    pre.selectNodeContents(el);
    pre.setEnd(range.startContainer, range.startOffset);
    const start = pre.toString().length;
    const text = range.toString();
    if (!text.trim()) return setSelection(null);
    setSelection({ text, start, end: start + text.length });
  };

  return (
    <div className="space-y-4">
      <Link to="/board/documents" className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"><ArrowLeft className="w-3.5 h-3.5" /> All documents</Link>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-white">{d.policyNumber ? `${d.policyNumber} · ` : ''}{d.title}</h1>
          <p className="text-sm text-slate-400 mt-1">
            {DOC_TYPE_LABELS[d.docType]} · {d.currentVersionNumber ? `Adopted version ${d.currentVersionNumber}` : 'Not yet adopted'}
            {d.nextReviewDue ? ` · Next review ${d.nextReviewDue}` : ''} · Reviewed every {d.reviewCadenceMonths} months
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {d.currentVersionId && !mySigned && session?.member && (
            <Button onClick={() => setSignOpen(true)}><FileSignature className="w-4 h-4" /> Sign current version</Button>
          )}
          {mySigned && <Badge color="green"><CheckCircle2 className="w-3.5 h-3.5" /> You signed v{d.currentVersionNumber}</Badge>}
        </div>
      </div>

      {act.error && <Alert kind="error" onClose={() => act.setError(null)}>{act.error}</Alert>}
      {act.success && <Alert kind="success" onClose={() => act.setSuccess(null)}>{act.success}</Alert>}

      <div className="grid lg:grid-cols-[1fr_320px] gap-4">
        <div className="space-y-4">
          <Card
            title={selected ? <span className="flex items-center gap-2">Version {selected.versionNumber} <Badge color={VERSION_COLOR[selected.status]}>{selected.status}</Badge>{selected.importedBaseline && <Badge>imported</Badge>}</span> : 'No versions'}
            actions={
              <div className="flex items-center gap-2">
                <select className={`${inputCls} w-auto py-1 text-xs`} value={compareTo || ''} onChange={(e) => setCompareTo(e.target.value || null)}>
                  <option value="">Compare with…</option>
                  {sortedVersions.filter((v) => v.id !== selected?.id).map((v) => <option key={v.id} value={v.id}>v{v.versionNumber} ({v.status})</option>)}
                </select>
              </div>
            }
          >
            {!selected ? <EmptyState title="No text yet." /> : compareVersion ? (
              <>
                <div className="flex items-center gap-2 text-xs text-slate-400 mb-2"><GitCompare className="w-3.5 h-3.5" /> Redline: changes from v{compareVersion.versionNumber} → v{selected.versionNumber}</div>
                <Redline from={compareVersion.bodyMarkdown} to={selected.bodyMarkdown} />
              </>
            ) : (
              <>
                {selected.attachment && (
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3 rounded-lg bg-slate-950 border border-slate-800 px-3 py-2.5 text-xs">
                    <div className="flex items-center gap-2 min-w-0">
                      <FileText className="w-4 h-4 text-amber-400 shrink-0" />
                      <div className="min-w-0">
                        <div className="text-white font-medium truncate">{selected.attachment.fileName}</div>
                        <div className="text-slate-500">Original attached file · {formatFileSize(selected.attachment.sizeBytes)}</div>
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {selected.attachment.contentType === PDF_MIME && (
                        <Button
                          size="sm"
                          variant="secondary"
                          loading={act.busy}
                          onClick={() => act.run(() => openDocumentAttachment({ documentId: documentId!, versionId: selected.id!, inline: true }))}
                        >
                          <ExternalLink className="w-3.5 h-3.5" /> View PDF
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        loading={act.busy}
                        onClick={() => act.run(() => openDocumentAttachment({ documentId: documentId!, versionId: selected.id!, inline: false }))}
                      >
                        <Download className="w-3.5 h-3.5" /> Download
                      </Button>
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 mb-2 text-xs text-slate-400">
                  <div className="flex items-center rounded-md bg-slate-950 border border-slate-800 p-0.5">
                    <button
                      type="button"
                      onClick={() => { setViewMode('formatted'); setSelection(null); }}
                      className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${viewMode === 'formatted' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'}`}
                    >
                      <Eye className="w-3 h-3" /> Formatted view
                    </button>
                    {selected.status !== 'superseded' && session?.member && (
                      <button
                        type="button"
                        onClick={() => setViewMode('suggest')}
                        className={`inline-flex items-center gap-1 px-2.5 py-1 rounded ${viewMode === 'suggest' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'}`}
                      >
                        <MessageSquarePlus className="w-3 h-3" /> Select text to suggest edit
                      </button>
                    )}
                  </div>
                  {viewMode === 'suggest' && selected.status !== 'superseded' && session?.member && (
                    <Button size="sm" variant="secondary" disabled={!selection} onClick={() => { setSuggestForm({ suggestedText: selection?.text || '', rationale: '' }); setSuggestOpen(true); }}>
                      <MessageSquarePlus className="w-3.5 h-3.5" /> Suggest edit
                    </Button>
                  )}
                </div>

                {viewMode === 'formatted' ? (
                  <div className="text-sm text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-5 max-h-[65vh] overflow-y-auto">
                    <SimpleMarkdown text={selected.bodyMarkdown} />
                  </div>
                ) : (
                  <div ref={textRef} onMouseUp={captureSelection} onKeyUp={captureSelection}
                    className="whitespace-pre-wrap text-sm leading-relaxed font-serif text-slate-200 bg-slate-950 border border-slate-800 rounded-lg p-4 max-h-[65vh] overflow-y-auto selection:bg-amber-500/40">
                    {selected.bodyMarkdown}
                  </div>
                )}
                <p className="text-[11px] text-slate-500 mt-2">Fingerprint (SHA-256): {selected.bodySha256.slice(0, 16)}… · {selected.changeSummary}</p>
              </>
            )}
          </Card>

          {isOfficer && selected && d.status !== 'retired' && (
            <Card title="Officer actions">
              <input
                ref={attachInputRef}
                type="file"
                accept=".docx,.doc,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (!f || !selected.id) return;
                  void act.run(
                    () => uploadDocumentAttachment({ documentId: documentId!, versionId: selected.id!, file: f }),
                    `Attached "${f.name}" to v${selected.versionNumber}.`
                  );
                }}
              />
              <div className="flex flex-wrap gap-2">
                <Button variant="secondary" onClick={() => { setEditorBody(selected.bodyMarkdown); setEditorSummary(''); setEditorFile(null); setEditorOpen(true); }}>Draft new version</Button>
                <Button variant="secondary" loading={act.busy} onClick={() => attachInputRef.current?.click()}>
                  <Paperclip className="w-4 h-4" /> {selected.attachment ? 'Replace Word / PDF' : 'Attach Word / PDF'}
                </Button>
                {['draft', 'proposed'].includes(selected.status) && <Button variant="secondary" loading={act.busy} onClick={() => post('open-review', { versionId: selected.id }, 'Members notified to review and suggest edits.')}>Request member review</Button>}
                {selected.status === 'draft' && <Button variant="secondary" loading={act.busy} onClick={() => post('propose', { versionId: selected.id }, 'Version proposed. Create an "Adopt policy" motion to vote on it.')}>Propose for adoption</Button>}
                {['draft', 'proposed'].includes(selected.status) && session?.org?.ai.enabled && (
                  <Button variant="secondary" loading={act.busy} onClick={() => act.run(() => boardFetch('board-policy-suggest', { body: { documentId, versionId: selected.id } }), 'AI suggestions added below for officer review.')}>
                    <Sparkles className="w-4 h-4" /> AI suggest edits
                  </Button>
                )}
                {selected.status === 'proposed' && (
                  <Link to={`/board/motions?newMotion=adopt&documentId=${documentId}&versionId=${selected.id}`}><Button>Create adoption motion</Button></Link>
                )}
                {isChairOrAdmin && ['draft', 'proposed'].includes(selected.status) && <Button variant="ghost" onClick={() => setAdoptOpen(true)}>Record off-portal adoption</Button>}
                {d.currentVersionId && <Button variant="ghost" loading={act.busy} onClick={() => post('request-signoff', {}, 'Sign-off reminders sent to members who have not signed.')}>Request sign-offs</Button>}
                {isChairOrAdmin && <Button variant="ghost" onClick={() => { if (confirm('Retire this document? It will be hidden from the active library.')) void post('retire', {}, 'Document retired.'); }}>Retire</Button>}
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card title="Versions">
            <ul className="space-y-1">
              {sortedVersions.map((v) => (
                <li key={v.id}>
                  <button onClick={() => { setSelectedId(v.id); setCompareTo(null); setSelection(null); }}
                    className={`w-full text-left px-3 py-2 rounded-lg text-sm ${v.id === selected?.id ? 'bg-amber-500/15 text-amber-200' : 'hover:bg-slate-800 text-slate-300'}`}>
                    <div className="flex items-center justify-between">v{v.versionNumber} <Badge color={VERSION_COLOR[v.status]}>{v.status}</Badge></div>
                    <div className="text-[11px] text-slate-500">{fmtDate((v.adoptedAt || v.createdAt) as string)}</div>
                  </button>
                </li>
              ))}
            </ul>
          </Card>

          <Card title={`Suggested edits (${versionSuggestions.filter((s) => s.status === 'open').length} open)`}>
            {versionSuggestions.length === 0 ? <p className="text-xs text-slate-500">None for this version.</p> : (
              <ul className="space-y-3">
                {versionSuggestions.map((s) => (
                  <li key={s.id} className="text-xs bg-slate-950 border border-slate-800 rounded-lg p-3 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-slate-300 font-semibold">{s.authorName}</span>
                      <Badge color={s.status === 'open' ? 'blue' : s.status === 'accepted' ? 'green' : 'slate'}>{s.status}</Badge>
                    </div>
                    {s.aiGenerated && <div className="flex gap-1"><Badge color="purple">AI · not legal advice</Badge>{s.requiresLegalReview && <Badge color="red">legal review</Badge>}</div>}
                    <div><del className="bg-red-500/20 text-red-300">{s.anchorText}</del></div>
                    <div>{s.suggestedText ? <ins className="bg-emerald-500/20 text-emerald-200 no-underline">{s.suggestedText}</ins> : <em className="text-slate-500">(delete)</em>}</div>
                    <div className="text-slate-400">{s.rationale}</div>
                    {s.status === 'open' && isOfficer && (
                      <div className="flex gap-1 pt-1">
                        <Button size="sm" variant="success" onClick={() => act.run(() => boardFetch('board-suggestions?action=resolve', { body: { suggestionId: s.id, status: 'accepted' } }))}><CheckCircle2 className="w-3 h-3" /> Accept</Button>
                        <Button size="sm" variant="ghost" onClick={() => act.run(() => boardFetch('board-suggestions?action=resolve', { body: { suggestionId: s.id, status: 'rejected' } }))}><XCircle className="w-3 h-3" /> Reject</Button>
                      </div>
                    )}
                    {s.status === 'open' && s.authorUid === session?.user.uid && !isOfficer && (
                      <Button size="sm" variant="ghost" onClick={() => act.run(() => boardFetch('board-suggestions?action=withdraw', { body: { suggestionId: s.id } }))}>Withdraw</Button>
                    )}
                    {s.status === 'accepted' && isOfficer && selected?.status !== 'superseded' && (
                      <label className="flex items-center gap-1.5 text-slate-300 pt-1">
                        <input type="checkbox" checked={checkedSuggestions.has(s.id)} onChange={(e) => { const n = new Set(checkedSuggestions); if (e.target.checked) n.add(s.id); else n.delete(s.id); setCheckedSuggestions(n); }} />
                        Include in next version
                      </label>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {isOfficer && checkedSuggestions.size > 0 && selected && (
              <Button className="w-full mt-3" loading={act.busy} onClick={() => act.run(async () => {
                await boardFetch('board-documents?action=apply-suggestions', { body: { documentId, versionId: selected.id, basedOnVersionId: selected.id, suggestionIds: [...checkedSuggestions], changeSummary: `Applied ${checkedSuggestions.size} accepted suggestion(s).` } });
                setCheckedSuggestions(new Set());
              }, 'New draft version created from accepted suggestions.')}>
                Create new version from {checkedSuggestions.size} accepted
              </Button>
            )}
          </Card>

          {d.currentVersionId && (
            <Card title={`Sign-offs on v${d.currentVersionNumber} (${signoffs.data.length}/${members.data.length})`}>
              <ul className="space-y-1 text-xs">
                {members.data.map((m) => {
                  const s = signoffs.data.find((x) => x.uid === m.uid);
                  return (
                    <li key={m.id} className="flex items-center justify-between">
                      <span className="text-slate-300">{m.displayName}</span>
                      {signedUids.has(m.uid) ? <span className="text-emerald-400">✓ {fmtDate(s?.signedAt as string)}</span> : <span className="text-slate-500">not signed</span>}
                    </li>
                  );
                })}
              </ul>
            </Card>
          )}
        </div>
      </div>

      <Modal open={suggestOpen} title="Suggest an edit" onClose={() => setSuggestOpen(false)}>
        {selection && selected && (
          <form className="space-y-3" onSubmit={(e) => {
            e.preventDefault();
            void act.run(async () => {
              await boardFetch('board-suggestions?action=create', { body: { documentId, versionId: selected.id, anchorText: selection.text, startOffset: selection.start, endOffset: selection.end, ...suggestForm } });
              setSuggestOpen(false);
              setSelection(null);
            }, 'Suggestion submitted to the officers.');
          }}>
            <Field label="Original text"><div className="text-xs bg-slate-950 border border-slate-800 rounded p-2 text-red-300 whitespace-pre-wrap max-h-40 overflow-y-auto">{selection.text}</div></Field>
            <Field label="Replace with (leave empty to delete)"><textarea className={`${inputCls} h-28`} value={suggestForm.suggestedText} onChange={(e) => setSuggestForm({ ...suggestForm, suggestedText: e.target.value })} /></Field>
            <Field label="Why?"><textarea className={`${inputCls} h-20`} required value={suggestForm.rationale} onChange={(e) => setSuggestForm({ ...suggestForm, rationale: e.target.value })} /></Field>
            <Button type="submit" loading={act.busy}>Submit suggestion</Button>
          </form>
        )}
      </Modal>

      <Modal open={editorOpen} title="Draft a new version" onClose={() => setEditorOpen(false)} wide>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            const r = await boardFetch<{ versionId: string }>('board-documents?action=new-version', { body: { documentId, basedOnVersionId: selected!.id, bodyMarkdown: editorBody, changeSummary: editorSummary } });
            if (editorFile) {
              await uploadDocumentAttachment({ documentId: documentId!, versionId: r.versionId, file: editorFile });
            }
            setEditorFile(null);
            setEditorOpen(false);
            setSelectedId(r.versionId);
          }, 'New draft version saved.');
        }}>
          <Field label="Summary of changes"><input className={inputCls} required value={editorSummary} onChange={(e) => setEditorSummary(e.target.value)} /></Field>
          <Field label="Document file & formatted text">
            <DocumentBodyEditor
              value={editorBody}
              onChange={setEditorBody}
              stagedFile={editorFile}
              onStagedFileChange={setEditorFile}
              heightClass="h-80"
            />
          </Field>
          <Button type="submit" loading={act.busy}>{editorFile ? 'Save draft version & attach file' : 'Save draft version'}</Button>
        </form>
      </Modal>

      <Modal open={signOpen} title="Sign governance document" onClose={() => setSignOpen(false)}>
        <div className="space-y-3 text-sm text-slate-300">
          <p>By signing, you attest that you have read <strong>{d.title}</strong> (version {d.currentVersionNumber}) and agree to comply with it. Your signature is dated, permanent, and recorded in the audit trail.</p>
          <Button loading={act.busy} onClick={() => act.run(async () => {
            await boardFetch('board-signoff', { body: { documentId, versionId: d.currentVersionId } });
            setSignOpen(false);
          }, 'Thank you — your sign-off is recorded.')}><FileSignature className="w-4 h-4" /> I have read and agree</Button>
        </div>
      </Modal>

      <Modal open={adoptOpen} title="Record off-portal adoption" onClose={() => setAdoptOpen(false)}>
        <form className="space-y-3" onSubmit={(e) => {
          e.preventDefault();
          void act.run(async () => {
            await boardFetch('board-documents?action=record-adoption', { body: { documentId, versionId: selected!.id, ...adoptForm } });
            setAdoptOpen(false);
          }, 'Adoption recorded.');
        }}>
          <Alert kind="info">Use this only when the board adopted this version outside the portal (e.g. a vote recorded in paper minutes). Normally, adopt by motion.</Alert>
          <Field label="Date adopted"><input type="date" required className={inputCls} value={adoptForm.adoptedAt} onChange={(e) => setAdoptForm({ ...adoptForm, adoptedAt: e.target.value })} /></Field>
          <Field label="Where is the vote recorded?" hint="e.g. 'Approved by 5-0 vote, minutes of Oct 12 2026 regular meeting'"><input className={inputCls} required value={adoptForm.note} onChange={(e) => setAdoptForm({ ...adoptForm, note: e.target.value })} /></Field>
          <Button type="submit" loading={act.busy}>Record adoption</Button>
        </form>
      </Modal>
    </div>
  );
};
