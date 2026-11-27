import React from 'react';

/**
 * Tiny, safe Markdown renderer (headings, paragraphs, bullet/numbered lists,
 * blockquotes, horizontal rules, tables, **bold**, *italic*, `code`).
 * Builds React elements only — never injects HTML — so it is safe for public, server-provided text.
 */
function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|`[^`]+`)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    if (tok.startsWith('**')) {
      out.push(<strong key={`${keyBase}-b${i++}`}>{tok.slice(2, -2)}</strong>);
    } else if (tok.startsWith('`')) {
      out.push(<code key={`${keyBase}-c${i++}`} className="px-1 py-0.5 rounded bg-slate-800 text-amber-200 text-[0.85em]">{tok.slice(1, -1)}</code>);
    } else {
      out.push(<em key={`${keyBase}-i${i++}`}>{tok.slice(1, -1)}</em>);
    }
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((c) => c.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{2,}:?\s*\|)+\s*:?-{2,}:?\s*\|?$/.test(trimmed);
}

export const SimpleMarkdown: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  let quote: string[] = [];

  const flushPara = () => {
    if (para.length) {
      blocks.push(<p key={`p${blocks.length}`} className="mb-3 leading-relaxed">{inline(para.join(' '), `p${blocks.length}`)}</p>);
      para = [];
    }
  };
  const flushQuote = () => {
    if (quote.length) {
      blocks.push(
        <blockquote key={`q${blocks.length}`} className="mb-3 pl-4 border-l-2 border-amber-500/50 text-slate-300 italic">
          {inline(quote.join(' '), `q${blocks.length}`)}
        </blockquote>
      );
      quote = [];
    }
  };
  const flushList = () => {
    if (list) {
      const Tag = list.ordered ? 'ol' : 'ul';
      blocks.push(
        <Tag key={`l${blocks.length}`} className={`mb-3 pl-5 space-y-1 ${list.ordered ? 'list-decimal' : 'list-disc'}`}>
          {list.items.map((it, i) => <li key={i}>{inline(it, `l${blocks.length}-${i}`)}</li>)}
        </Tag>
      );
      list = null;
    }
  };

  for (let idx = 0; idx < lines.length; idx++) {
    const raw = lines[idx];
    const line = raw.trimEnd();

    // Markdown table: header row + separator row
    if (line.includes('|') && idx + 1 < lines.length && isTableSeparator(lines[idx + 1])) {
      flushPara();
      flushList();
      flushQuote();
      const headers = splitTableRow(line);
      const rows: string[][] = [];
      idx += 2;
      while (idx < lines.length && lines[idx].trim().includes('|')) {
        rows.push(splitTableRow(lines[idx]));
        idx++;
      }
      idx--;
      blocks.push(
        <div key={`t${blocks.length}`} className="mb-4 overflow-x-auto">
          <table className="w-full text-sm border-collapse border border-slate-700">
            <thead>
              <tr className="bg-slate-800/80">
                {headers.map((h, ci) => (
                  <th key={ci} className="border border-slate-700 px-3 py-1.5 text-left font-semibold">{inline(h, `th${blocks.length}-${ci}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, ri) => (
                <tr key={ri} className="even:bg-slate-900/40">
                  {headers.map((_, ci) => (
                    <td key={ci} className="border border-slate-700 px-3 py-1.5 align-top">{inline(r[ci] || '', `td${blocks.length}-${ri}-${ci}`)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
      continue;
    }

    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const hr = /^(\s*[-*_]\s*){3,}$/.test(line);
    const bq = line.match(/^>\s?(.*)$/);
    const ul = line.match(/^\s*[-*•]\s+(.*)$/);
    const ol = line.match(/^\s*\d+[.)]\s+(.*)$/);

    if (hr) {
      flushPara();
      flushList();
      flushQuote();
      blocks.push(<hr key={`hr${blocks.length}`} className="my-4 border-slate-700" />);
    } else if (h) {
      flushPara();
      flushList();
      flushQuote();
      const level = h[1].length;
      const cls =
        level === 1
          ? 'text-xl font-extrabold mt-4 mb-2'
          : level === 2
          ? 'text-lg font-bold mt-4 mb-2'
          : 'text-base font-semibold mt-3 mb-1';
      blocks.push(React.createElement(`h${Math.min(level + 1, 6)}`, { key: `h${blocks.length}`, className: cls }, inline(h[2], `h${blocks.length}`)));
    } else if (bq) {
      flushPara();
      flushList();
      quote.push(bq[1]);
    } else if (ul || ol) {
      flushPara();
      flushQuote();
      const ordered = Boolean(ol);
      if (!list || list.ordered !== ordered) {
        flushList();
        list = { ordered, items: [] };
      }
      list.items.push((ul || ol)![1]);
    } else if (/^\s{2,}-\s+/.test(raw) && list) {
      list.items[list.items.length - 1] += ` — ${raw.replace(/^\s+-\s+/, '')}`;
    } else if (!line.trim()) {
      flushPara();
      flushList();
      flushQuote();
    } else {
      flushList();
      flushQuote();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  flushQuote();
  return <div className={className}>{blocks}</div>;
};
