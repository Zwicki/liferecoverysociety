import TurndownService from 'turndown';
import { boardFetch } from '../api';
import type { DocumentAttachment } from '../../shared/board/types';

export const DOCX_MIME = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const DOC_MIME = 'application/msword';
export const PDF_MIME = 'application/pdf';
export const MAX_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export function inferDocumentMime(file: File): string {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.docx')) return DOCX_MIME;
  if (lower.endsWith('.doc')) return DOC_MIME;
  if (lower.endsWith('.pdf')) return PDF_MIME;
  return file.type || '';
}

export function isSupportedAttachment(file: File): boolean {
  const mime = inferDocumentMime(file);
  return mime === DOCX_MIME || mime === DOC_MIME || mime === PDF_MIME;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function titleFromFileName(fileName: string): string {
  return fileName
    .replace(/\.(docx|doc|pdf)$/i, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildTurndown(): TurndownService {
  const td = new TurndownService({
    headingStyle: 'atx',
    bulletListMarker: '-',
    emDelimiter: '*',
    strongDelimiter: '**',
    hr: '---',
  });

  // Strip Word style/meta/xml blocks cleanly
  td.remove(['style', 'script', 'meta', 'link', 'title', 'xml'] as unknown as TurndownService.Filter);

  // Convert HTML tables (common in Word policies) into clean Markdown pipe tables
  td.addRule('markdownTable', {
    filter: 'table',
    replacement(_content, node) {
      const table = node as HTMLTableElement;
      const rows = Array.from(table.querySelectorAll('tr')).map((tr) =>
        Array.from(tr.querySelectorAll('th, td')).map((cell) =>
          (cell.textContent || '').replace(/\s+/g, ' ').replace(/\|/g, '\\|').trim()
        )
      ).filter((r) => r.some((c) => c.length > 0));
      if (rows.length === 0) return '';
      const colCount = Math.max(...rows.map((r) => r.length));
      const pad = (r: string[]) => Array.from({ length: colCount }, (_, i) => r[i] || '');
      const header = pad(rows[0]);
      const sep = Array.from({ length: colCount }, () => '---');
      const body = rows.slice(1).map(pad);
      const lines = [
        `| ${header.join(' | ')} |`,
        `| ${sep.join(' | ')} |`,
        ...body.map((r) => `| ${r.join(' | ')} |`),
      ];
      return `\n\n${lines.join('\n')}\n\n`;
    },
  });

  return td;
}

/**
 * Convert HTML (from Microsoft Word clipboard paste, Google Docs, or Mammoth .docx conversion)
 * into clean Markdown that preserves headings, bold, italic, lists, blockquotes, and tables.
 */
export function htmlToMarkdown(rawHtml: string): string {
  // Strip Word conditional comments like <!--[if gte mso 9]>...<![endif]-->
  const cleaned = rawHtml
    .replace(/<!--\[if[\s\S]*?<!\[endif\]-->/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/<o:p>\s*<\/o:p>/gi, '')
    .replace(/<\/?o:p>/gi, '');

  const td = buildTurndown();
  const md = td.turndown(cleaned);
  return md
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * Extract formatted Markdown from a Word (.docx) file right in the browser using Mammoth.
 */
export async function importDocxFile(file: File): Promise<{
  markdown: string;
  suggestedTitle: string;
  warnings: string[];
}> {
  const mammoth = await import('mammoth');
  const arrayBuffer = await file.arrayBuffer();
  const result = await mammoth.convertToHtml({ arrayBuffer });
  const markdown = htmlToMarkdown(result.value || '');
  const warnings = (result.messages || [])
    .filter((m) => m.type === 'warning')
    .map((m) => m.message)
    .slice(0, 3);
  return {
    markdown,
    suggestedTitle: titleFromFileName(file.name),
    warnings,
  };
}

/**
 * Upload an original Word (.docx/.doc) or PDF file to GCS via signed URL and attach it to a document version.
 */
export async function uploadDocumentAttachment(params: {
  documentId: string;
  versionId: string;
  file: File;
}): Promise<DocumentAttachment> {
  const contentType = inferDocumentMime(params.file);
  if (!isSupportedAttachment(params.file)) {
    throw new Error('Only Word (.docx, .doc) and PDF (.pdf) files are supported.');
  }
  if (params.file.size > MAX_ATTACHMENT_BYTES) {
    throw new Error('File must be 25 MB or smaller.');
  }

  const slot = await boardFetch<{ url: string; storagePath: string; contentType: string; fileName: string }>(
    'board-documents?action=attachment-upload-url',
    {
      body: {
        documentId: params.documentId,
        versionId: params.versionId,
        fileName: params.file.name,
        contentType,
        sizeBytes: params.file.size,
      },
    }
  );

  const put = await fetch(slot.url, {
    method: 'PUT',
    headers: { 'Content-Type': slot.contentType },
    body: params.file,
  });
  if (!put.ok) {
    throw new Error(`File upload failed (HTTP ${put.status}). Please try again.`);
  }

  const confirmed = await boardFetch<{ attachment: DocumentAttachment }>(
    'board-documents?action=attachment-confirm',
    {
      body: {
        documentId: params.documentId,
        versionId: params.versionId,
        fileName: params.file.name,
        contentType: slot.contentType,
        storagePath: slot.storagePath,
      },
    }
  );
  return confirmed.attachment;
}

/**
 * Request a short-lived signed URL for an attached Word/PDF file and open or download it.
 */
export async function openDocumentAttachment(params: {
  documentId: string;
  versionId: string;
  inline?: boolean;
}): Promise<void> {
  const res = await boardFetch<{ url: string; fileName: string; contentType: string }>(
    'board-documents?action=attachment-download-url',
    {
      body: {
        documentId: params.documentId,
        versionId: params.versionId,
        inline: params.inline === true,
      },
    }
  );
  window.open(res.url, '_blank', 'noopener,noreferrer');
}
