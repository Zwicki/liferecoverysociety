import React, { useRef, useState } from 'react';
import { Bold, Eye, FileText, Heading1, Heading2, Heading3, Italic, List, ListOrdered, Paperclip, Pencil, Upload, X } from 'lucide-react';
import { SimpleMarkdown } from '../../components/common/SimpleMarkdown';
import {
  DOCX_MIME,
  formatFileSize,
  htmlToMarkdown,
  importDocxFile,
  inferDocumentMime,
  isSupportedAttachment,
  MAX_ATTACHMENT_BYTES,
  titleFromFileName,
} from '../utils/wordImport';
import { inputCls } from './ui';

interface DocumentBodyEditorProps {
  value: string;
  onChange: (next: string) => void;
  stagedFile: File | null;
  onStagedFileChange: (file: File | null) => void;
  onSuggestedTitle?: (title: string) => void;
  heightClass?: string;
  required?: boolean;
}

export const DocumentBodyEditor: React.FC<DocumentBodyEditorProps> = ({
  value,
  onChange,
  stagedFile,
  onStagedFileChange,
  onSuggestedTitle,
  heightClass = 'h-72',
  required = true,
}) => {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [mode, setMode] = useState<'edit' | 'preview'>('edit');
  const [importing, setImporting] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [lastPasteUndo, setLastPasteUndo] = useState<{ prevValue: string; plainText: string; start: number; end: number } | null>(null);

  const handleFile = async (file: File) => {
    setError(null);
    setNotice(null);
    if (!isSupportedAttachment(file)) {
      setError('Please choose a Word document (.docx or .doc) or PDF (.pdf).');
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setError('File must be 25 MB or smaller.');
      return;
    }

    onStagedFileChange(file);
    if (onSuggestedTitle) {
      onSuggestedTitle(titleFromFileName(file.name));
    }

    const mime = inferDocumentMime(file);
    if (mime === DOCX_MIME) {
      setImporting(true);
      try {
        const res = await importDocxFile(file);
        if (res.markdown) {
          onChange(res.markdown);
          setNotice(`Imported formatted text from "${file.name}". The original Word file will also be attached when you save.`);
        } else {
          setNotice(`"${file.name}" will be attached when you save. No extractable text was found — you can paste text below if needed.`);
        }
      } catch (err) {
        setError(err instanceof Error ? `Could not read Word text (${err.message}). The file is still attached.` : 'Could not read Word text. The file is still attached.');
      } finally {
        setImporting(false);
      }
    } else {
      if (!value.trim()) {
        onChange(`*Original file attached: ${file.name}*`);
      }
      setNotice(`"${file.name}" will be attached when you save. You can also paste formatted text below if you want members to suggest inline edits.`);
    }
  };

  const handlePaste: React.ClipboardEventHandler<HTMLTextAreaElement> = (e) => {
    const html = e.clipboardData?.getData('text/html');
    if (!html || !html.trim()) return;
    // Only intercept rich paste if it actually contains structural/formatting HTML tags
    if (!/<(h[1-6]|strong|b|em|i|ul|ol|li|table|p|div|blockquote)\b/i.test(html)) return;

    const md = htmlToMarkdown(html);
    if (!md) return;

    e.preventDefault();
    const el = e.currentTarget;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const plain = e.clipboardData.getData('text/plain') || '';
    setLastPasteUndo({ prevValue: value, plainText: plain, start, end });
    const next = value.slice(0, start) + md + value.slice(end);
    onChange(next);
    setNotice('Pasted with formatting preserved from Word / rich text.');
    setError(null);
  };

  const pasteAsPlainInstead = () => {
    if (!lastPasteUndo) return;
    const { prevValue, plainText, start, end } = lastPasteUndo;
    onChange(prevValue.slice(0, start) + plainText + prevValue.slice(end));
    setLastPasteUndo(null);
    setNotice('Switched to plain text paste.');
  };

  const wrapSelection = (prefix: string, suffix = '', placeholder = 'text') => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const selected = value.slice(start, end) || placeholder;
    const next = value.slice(0, start) + prefix + selected + suffix + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + prefix.length, start + prefix.length + selected.length);
    });
  };

  const prefixLines = (prefix: string) => {
    const el = textareaRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const lineStart = value.lastIndexOf('\n', start - 1) + 1;
    const lineEndIdx = value.indexOf('\n', end);
    const lineEnd = lineEndIdx === -1 ? value.length : lineEndIdx;
    const block = value.slice(lineStart, lineEnd);
    const updated = block
      .split('\n')
      .map((line, i) => (prefix === '1. ' ? `${i + 1}. ${line}` : `${prefix}${line}`))
      .join('\n');
    onChange(value.slice(0, lineStart) + updated + value.slice(lineEnd));
    requestAnimationFrame(() => el.focus());
  };

  return (
    <div className="space-y-2.5">
      {/* Word / PDF Upload Dropzone */}
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          const f = e.dataTransfer.files?.[0];
          if (f) void handleFile(f);
        }}
        className="rounded-lg border border-dashed border-slate-700 bg-slate-950/70 p-3 flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex items-center gap-2.5 text-xs text-slate-300">
          <Upload className="w-4 h-4 text-amber-400 shrink-0" />
          <div>
            <div className="font-medium text-white">Upload a Word (.docx) or PDF (.pdf) file</div>
            <div className="text-slate-400">Word files automatically keep headings, bold, lists, and tables — and the original file is attached for download.</div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".docx,.doc,.pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/msword,application/pdf"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void handleFile(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            disabled={importing}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 px-3 py-1.5 text-xs font-semibold transition"
          >
            <Paperclip className="w-3.5 h-3.5" />
            {importing ? 'Importing Word file…' : stagedFile ? 'Replace file' : 'Choose Word / PDF'}
          </button>
        </div>
      </div>

      {stagedFile && (
        <div className="flex items-center justify-between gap-2 rounded-lg bg-amber-500/10 border border-amber-500/30 px-3 py-2 text-xs text-amber-200">
          <div className="flex items-center gap-2 min-w-0">
            <FileText className="w-4 h-4 shrink-0 text-amber-400" />
            <span className="font-medium truncate">{stagedFile.name}</span>
            <span className="text-amber-300/70 shrink-0">({formatFileSize(stagedFile.size)})</span>
          </div>
          <button
            type="button"
            onClick={() => onStagedFileChange(null)}
            className="text-amber-300 hover:text-white p-0.5"
            title="Remove attachment"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {error && (
        <div className="rounded-lg bg-red-500/10 border border-red-500/30 px-3 py-2 text-xs text-red-200">{error}</div>
      )}
      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-emerald-500/10 border border-emerald-500/30 px-3 py-2 text-xs text-emerald-200">
          <span>{notice}</span>
          {lastPasteUndo && (
            <button type="button" onClick={pasteAsPlainInstead} className="underline text-emerald-100 hover:text-white">
              Paste as plain text instead
            </button>
          )}
        </div>
      )}

      {/* Formatting Toolbar + Edit/Preview Toggle */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-t-lg border border-b-0 border-slate-700 bg-slate-900 px-2 py-1.5">
        <div className="flex items-center gap-1">
          {mode === 'edit' && (
            <>
              <button type="button" onClick={() => prefixLines('# ')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Heading 1"><Heading1 className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => prefixLines('## ')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Heading 2"><Heading2 className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => prefixLines('### ')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Heading 3"><Heading3 className="w-3.5 h-3.5" /></button>
              <span className="w-px h-4 bg-slate-700 mx-1" />
              <button type="button" onClick={() => wrapSelection('**', '**', 'bold text')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Bold"><Bold className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => wrapSelection('*', '*', 'italic text')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Italic"><Italic className="w-3.5 h-3.5" /></button>
              <span className="w-px h-4 bg-slate-700 mx-1" />
              <button type="button" onClick={() => prefixLines('- ')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Bullet list"><List className="w-3.5 h-3.5" /></button>
              <button type="button" onClick={() => prefixLines('1. ')} className="p-1.5 rounded hover:bg-slate-800 text-slate-300" title="Numbered list"><ListOrdered className="w-3.5 h-3.5" /></button>
            </>
          )}
          {mode === 'preview' && <span className="text-xs text-slate-400 px-1.5">Formatted preview</span>}
        </div>
        <div className="flex items-center rounded-md bg-slate-950 border border-slate-800 p-0.5 text-xs">
          <button
            type="button"
            onClick={() => setMode('edit')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded ${mode === 'edit' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'}`}
          >
            <Pencil className="w-3 h-3" /> Edit
          </button>
          <button
            type="button"
            onClick={() => setMode('preview')}
            className={`inline-flex items-center gap-1 px-2 py-1 rounded ${mode === 'preview' ? 'bg-amber-500 text-slate-950 font-semibold' : 'text-slate-400 hover:text-white'}`}
          >
            <Eye className="w-3 h-3" /> Preview
          </button>
        </div>
      </div>

      {mode === 'edit' ? (
        <textarea
          ref={textareaRef}
          className={`${inputCls} rounded-t-none -mt-2.5 font-mono text-xs ${heightClass}`}
          required={required}
          placeholder="Upload a Word (.docx) or PDF above, or copy & paste directly from Word — headings, bold, lists, and tables are preserved automatically."
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onPaste={handlePaste}
        />
      ) : (
        <div className={`-mt-2.5 rounded-b-lg border border-slate-700 bg-slate-950 p-4 overflow-y-auto text-sm text-slate-200 ${heightClass}`}>
          {value.trim() ? <SimpleMarkdown text={value} /> : <p className="text-slate-500 italic">Nothing to preview yet.</p>}
        </div>
      )}
    </div>
  );
};
