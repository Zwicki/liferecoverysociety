import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Phone,
  FileText,
  ShieldCheck,
  ExternalLink,
  BedDouble,
} from 'lucide-react';
import { siteConfig } from '../config/siteConfig';
import { SEOHead } from '../components/layout/SEOHead';

interface LiveHouseOccupancy {
  name: string;
  capacityBeds: number;
  occupiedBeds: number;
  availableBeds: number;
  occupancyPercent: number;
}

const PUSH_APPLY_EMBED_URL = 'https://pushforrecovery.com/apply?embed=lrs';
const PUSH_APPLY_DIRECT_URL = 'https://pushforrecovery.com/apply?signin=1';

export const AdmissionsPage: React.FC = () => {
  const [iframeHeight, setIframeHeight] = useState<number>(1350);
  const [mensOccupancy, setMensOccupancy] = useState<LiveHouseOccupancy | null>(null);

  // Auto-resize embedded PUSH Admissions Portal so there are no inner scrollbars
  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.origin !== 'https://pushforrecovery.com') return;
      if (event.data?.type === 'push-apply-height' && typeof event.data.height === 'number') {
        setIframeHeight(Math.max(700, Math.min(4500, Math.ceil(event.data.height))));
      }
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // Fetch live bed availability for Mens Made for More House from PUSH for Recovery
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('https://pushforrecovery.com/api/public/sober-living/impact');
        if (!res.ok) return;
        const data = await res.json();
        const houses = Array.isArray(data?.houses) ? data.houses : [];
        const match =
          houses.find((h: any) => {
            const n = String(h?.name || '').toLowerCase();
            return n.includes('mens') || n.includes("men's") || (n.includes('made for more') && !n.includes('women'));
          }) || houses[0];
        if (!cancelled && match) {
          const capacityBeds = Number(match.capacityBeds ?? match.bedCapacity ?? 0);
          const occupiedBeds = Number(match.occupiedBeds ?? match.currentResidents ?? 0);
          const availableBeds =
            typeof match.availableBeds === 'number'
              ? Math.max(0, match.availableBeds)
              : Math.max(0, capacityBeds - occupiedBeds);
          const occupancyPercent =
            typeof match.occupancyPercent === 'number'
              ? match.occupancyPercent
              : capacityBeds > 0
              ? Math.round((occupiedBeds / capacityBeds) * 100)
              : 0;
          if (capacityBeds > 0) {
            setMensOccupancy({
              name: String(match.name || 'Mens Made for More House'),
              capacityBeds,
              occupiedBeds,
              availableBeds,
              occupancyPercent,
            });
          }
        }
      } catch {
        // Non-blocking
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-12 py-12">
      <SEOHead
        title="Apply for Residency | Made for More Recovery Housing"
        description="Apply online for admission to Made for More Level II recovery residence in Chillicothe, Ohio. Review all 12 NARR admissions criteria, submit your pre-screening, and track your application through PUSH for Recovery."
        canonicalPath="/admissions"
        breadcrumbs={[
          { name: "Home", item: "/" },
          { name: "Admissions", item: "/admissions" },
        ]}
        keywords={[
          "sober living application Chillicothe",
          "recovery housing admission Ohio",
          "apply for Made for More",
          "sober home bed availability Ross County",
          "men recovery house admission",
          "women recovery house admission",
        ]}
      />

      {/* Header */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-4">
        <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-phoenix-600/20 border border-phoenix-500/30 text-xs font-semibold text-phoenix-400">
          <FileText className="w-4 h-4 text-phoenix-500" />
          <span>Official Made for More &amp; PUSH for Recovery Intake</span>
        </div>
        <h1 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
          Admissions &amp; Resident Application
        </h1>
        <p className="text-base sm:text-lg text-slate-300 max-w-3xl mx-auto">
          Review all 12 Life Recovery Society NARR Level II admissions criteria and submit your pre-screening below. Your application is securely stored in <strong className="text-white">PUSH for Recovery</strong> so our House Management team can schedule your interview and unlock your Full Application.
        </p>
      </section>

      {/* Main Embedded PUSH Portal + Sidebar */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          {/* Left Column: Embedded Official PUSH for Recovery Admissions Portal */}
          <div className="lg:col-span-9 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-5 py-3.5 text-xs">
              <div className="text-slate-300">
                <strong className="text-white">Powered by PUSH for Recovery:</strong> All 12 criteria, pre-screening, interview status, and full application live in one secure workflow.
              </div>
              <a
                href={PUSH_APPLY_DIRECT_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-bold transition shrink-0"
              >
                <span>Sign In / Full Screen Portal</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="rounded-3xl overflow-hidden bg-slate-900/40 border border-slate-800 shadow-2xl">
              <iframe
                title="Life Recovery Society Admissions & Application Portal"
                src={PUSH_APPLY_EMBED_URL}
                style={{ height: `${iframeHeight}px` }}
                className="w-full border-0 bg-transparent transition-[height] duration-300"
                allow="clipboard-write"
              />
            </div>
          </div>

          {/* Right Column: Live Occupancy, Quick Summary & Helpline */}
          <div className="lg:col-span-3 space-y-6">
            {mensOccupancy && (
              <div className="bg-slate-900/90 border border-emerald-500/30 rounded-3xl p-6 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-emerald-400">
                    <BedDouble className="w-5 h-5" />
                    <h3 className="text-sm font-bold text-white">Men's House Beds</h3>
                  </div>
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                </div>
                <div className="text-2xl font-extrabold text-white">
                  {mensOccupancy.availableBeds}{' '}
                  <span className="text-sm font-semibold text-emerald-300">
                    {mensOccupancy.availableBeds === 1 ? 'Bed' : 'Beds'} Open
                  </span>
                </div>
                <div className="w-full h-2 rounded-full bg-slate-800 overflow-hidden">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400"
                    style={{ width: `${Math.min(100, Math.max(0, mensOccupancy.occupancyPercent))}%` }}
                  />
                </div>
                <p className="text-[11px] text-slate-400">
                  {mensOccupancy.occupiedBeds} of {mensOccupancy.capacityBeds} beds occupied ({mensOccupancy.occupancyPercent}%) · Live from PUSH for Recovery.
                </p>
              </div>
            )}

            <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-amber-400">
                <ShieldCheck className="w-5 h-5" />
                <h3 className="text-base font-bold text-white">How Admissions Works</h3>
              </div>
              <ul className="space-y-2.5 text-xs text-slate-300">
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Acknowledge all 12 NARR Level II criteria &amp; complete Pre-Screening</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>New applicants automatically get a PUSH for Recovery account to track status</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>House Management contacts you for your pre-housing interview</span>
                </li>
                <li className="flex items-start gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                  <span>Once approved, sign into PUSH to complete Step 4 (Full Application) &amp; bed assignment</span>
                </li>
              </ul>
            </div>

            <div className="bg-gradient-to-br from-slate-900 to-slate-850 border border-phoenix-500/30 rounded-3xl p-6 space-y-3">
              <h3 className="text-base font-bold text-white">Have Questions First?</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                If you are a case manager coordinating bed availability or a family member with questions, call our intake line directly:
              </p>
              <div className="pt-1">
                <a
                  href={`tel:${siteConfig.contact.phone.replace(/[^0-9]/g, '')}`}
                  className="inline-flex items-center gap-2 text-phoenix-400 hover:text-phoenix-300 font-bold text-sm"
                >
                  <Phone className="w-4 h-4" />
                  <span>{siteConfig.contact.phoneFormatted}</span>
                </a>
                <div className="text-[11px] text-slate-400 mt-1">
                  Email: <a href={`mailto:${siteConfig.contact.email}`} className="text-slate-300 underline">{siteConfig.contact.email}</a>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};
