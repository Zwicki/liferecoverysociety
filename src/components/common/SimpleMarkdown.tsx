import React from 'react';

/**
 * Tiny, safe Markdown renderer (headings, paragraphs, bullet/numbered lists, **bold**, *italic*).
 * Builds React elements only — never injects HTML — so it is safe for public, server-provided text.
 */
function inline(text: string, keyBase: string): React.ReactNode[] {
  const out: React.ReactNode[] = [];
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let m: RegExpExecArray | null;
  let i = 0;
  while ((m = re.exec(text))) {
    if (m.index > last) out.push(text.slice(last, m.index));
    const tok = m[0];
    out.push(tok.startsWith('**') ? <strong key={`${keyBase}-b${i++}`}>{tok.slice(2, -2)}</strong> : <em key={`${keyBase}-i${i++}`}>{tok.slice(1, -1)}</em>);
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(text.slice(last));
  return out;
}

export const SimpleMarkdown: React.FC<{ text: string; className?: string }> = ({ text, className = '' }) => {
  const lines = (text || '').replace(/\r\n/g, '\n').split('\n');
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  let para: string[] = [];
  const flushPara = () => {
    if (para.length) {
      blocks.push(<p key={`p${blocks.length}`} className="mb-3">{inline(para.join(' '), `p${blocks.length}`)}</p>);
      para = [];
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
  for (const raw of lines) {
    const line = raw.trimEnd();
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    const ul = line.match(/^\s*[-*]\s+(.*)$/);
    const ol = line.match(/^\s*\d+\.\s+(.*)$/);
    if (h) {
      flushPara();
      flushList();
      const level = h[1].length;
      const cls = level === 1 ? 'text-xl font-extrabold mt-2 mb-3' : level === 2 ? 'text-lg font-bold mt-4 mb-2' : 'text-base font-semibold mt-3 mb-1';
      blocks.push(React.createElement(`h${Math.min(level + 1, 6)}`, { key: `h${blocks.length}`, className: cls }, inline(h[2], `h${blocks.length}`)));
    } else if (ul || ol) {
      flushPara();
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
    } else {
      flushList();
      para.push(line.trim());
    }
  }
  flushPara();
  flushList();
  return <div className={className}>{blocks}</div>;
};
