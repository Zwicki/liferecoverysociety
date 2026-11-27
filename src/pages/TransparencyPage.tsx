import React, { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ShieldCheck, FileText, Users, Scale, ChevronDown, ChevronUp, Landmark } from 'lucide-react';
import { SEOHead } from '../components/layout/SEOHead';
import { SimpleMarkdown } from '../components/common/SimpleMarkdown';

interface PublicItem {
  id: string;
  itemType: 'minutes' | 'summary' | 'policy' | 'annual_report';
  title: string;
  meetingDate: string | null;
  docType: string | null;
  summary: string | null;
  bodyMarkdown: string;
  publishedAt: string | null;
}

const Item: React.FC<{ item: PublicItem }> = ({ item }) => {
  const [open, setOpen] = useState(false);
  return (
    <article className="bg-slate-900 border border-slate-800 rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-lg font-bold text-white">{item.title}</h3>
          {item.meetingDate && <p className="text-xs text-slate-400 mt-0.5">{item.itemType === 'policy' ? 'Effective' : 'Meeting date'}: {item.meetingDate}</p>}
        </div>
        {item.bodyMarkdown && (
          <button onClick={() => setOpen(!open)} className="shrink-0 inline-flex items-center gap-1 text-sm text-amber-400 hover:text-amber-300" aria-expanded={open}>
            {open ? <>Hide <ChevronUp className="w-4 h-4" /></> : <>{item.itemType === 'policy' ? 'Read policy' : 'Read full minutes'} <ChevronDown className="w-4 h-4" /></>}
          </button>
        )}
      </div>
      {item.summary && <p className="text-sm text-slate-300 mt-3 leading-relaxed whitespace-pre-wrap">{item.summary}</p>}
      {open && item.bodyMarkdown && (
        <div className="mt-4 pt-4 border-t border-slate-800">
          <SimpleMarkdown text={item.bodyMarkdown} className="text-sm text-slate-300 leading-relaxed font-serif" />
        </div>
      )}
    </article>
  );
};

export const TransparencyPage: React.FC = () => {
  const [items, setItems] = useState<PublicItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/board-public?organizationId=lrs')
      .then((r) => r.json())
      .then((p) => {
        setItems(p?.data?.items || []);
        if (p?.data?.notice) setNotice(p.data.notice);
      })
      .catch(() => setNotice('The transparency feed is temporarily unavailable.'))
      .finally(() => setLoading(false));
  }, []);

  const meetingsItems = useMemo(() => items.filter((i) => i.itemType === 'minutes' || i.itemType === 'summary'), [items]);
  const policies = useMemo(() => items.filter((i) => i.itemType === 'policy'), [items]);

  return (
    <div className="bg-slate-950 min-h-screen">
      <SEOHead
        title="Transparency & Board Governance | Life Recovery Society"
        description="Approved board meeting summaries, minutes, and governing policies of Life Recovery Society, a faith-based 501(c)(3) nonprofit in Chillicothe, Ohio."
        canonicalPath="/transparency"
        keywords={['Life Recovery Society board', 'nonprofit transparency Ohio', 'board minutes', 'recovery residence governance', 'Chillicothe nonprofit']}
        breadcrumbs={[{ name: 'Home', item: '/' }, { name: 'Transparency', item: '/transparency' }]}
      />
      <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 uppercase"><Landmark className="w-4 h-4" /> Accountability</div>
          <h1 className="mt-3 text-4xl font-extrabold text-white">Transparency & Board Governance</h1>
          <p className="mt-4 text-lg text-slate-300 max-w-3xl">
            Life Recovery Society is governed by a volunteer board of directors. We share approved meeting summaries and our governing policies so donors,
            grant partners, and our community can see how decisions are made.
          </p>
          <div className="mt-8 grid sm:grid-cols-3 gap-4">
            {[
              { icon: ShieldCheck, t: '501(c)(3) nonprofit', d: 'Tax-exempt, faith-based charity serving Chillicothe & Ross County, Ohio.' },
              { icon: Scale, t: 'Conflict-of-interest policy', d: 'Directors disclose conflicts and recuse themselves from related votes.' },
              { icon: Users, t: 'NARR Level II standards', d: 'Our recovery residences follow NARR and Ohio Recovery Housing quality standards.' },
            ].map((c) => (
              <div key={c.t} className="bg-slate-900/80 border border-slate-800 rounded-xl p-4">
                <c.icon className="w-5 h-5 text-amber-400" />
                <div className="text-sm font-bold text-white mt-2">{c.t}</div>
                <p className="text-xs text-slate-400 mt-1">{c.d}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-12">
        {loading ? (
          <p className="text-slate-400">Loading…</p>
        ) : (
          <>
            {notice && items.length === 0 && <p className="text-sm text-slate-400">{notice}</p>}
            <section>
              <h2 className="text-2xl font-bold text-white mb-4 flex items-center gap-2"><Users className="w-5 h-5 text-amber-400" /> Board meeting summaries & approved minutes</h2>
              {meetingsItems.length === 0 ? <p className="text-slate-400 text-sm">Approved meeting summaries will be posted here.</p> : (
                <div className="space-y-4">{meetingsItems.map((i) => <Item key={i.id} item={i} />)}</div>
              )}
            </section>
            <section>
              <h2 className="text-2xl font-bold text-white mb-4 flex items-center gap-2"><FileText className="w-5 h-5 text-amber-400" /> Governing documents & policies</h2>
              {policies.length === 0 ? <p className="text-slate-400 text-sm">Adopted governing policies will be posted here.</p> : (
                <div className="space-y-4">{policies.map((i) => <Item key={i.id} item={i} />)}</div>
              )}
            </section>
          </>
        )}
        <p className="text-xs text-slate-500 border-t border-slate-800 pt-6">
          Published items are approved by the board. Closed (executive) session discussions and private information about residents or individuals are never published.
          Questions? <Link to="/contact" className="text-amber-400 hover:text-amber-300">Contact us</Link>.
        </p>
      </div>
    </div>
  );
};
