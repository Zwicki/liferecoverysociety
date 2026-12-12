import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ShieldCheck,
  Users,
  Briefcase,
  CheckCircle2,
  Clock,
  Sparkles,
  ArrowRight,
  Shield,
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
  roomsCount?: number;
}

function extractMensHouse(houses: any[]): LiveHouseOccupancy | null {
  if (!Array.isArray(houses) || houses.length === 0) return null;
  const match =
    houses.find((h) => {
      const n = String(h?.name || '').toLowerCase();
      return n.includes('mens') || n.includes("men's") || (n.includes('made for more') && !n.includes('women'));
    }) ||
    houses.find((h) => {
      const g = String(h?.gender || '').toLowerCase();
      return g === 'men' || g === 'mens' || g === 'male';
    }) ||
    houses[0];
  if (!match) return null;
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
  return {
    name: String(match.name || 'Mens Made for More House'),
    capacityBeds,
    occupiedBeds,
    availableBeds,
    occupancyPercent,
    roomsCount: Number(match.roomsCount ?? 0) || undefined,
  };
}

export const MadeForMorePage: React.FC = () => {
  const [mensOccupancy, setMensOccupancy] = useState<LiveHouseOccupancy | null>(null);
  const [loadingOccupancy, setLoadingOccupancy] = useState<boolean>(true);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        // Primary: live PUSH for Recovery zero-PHI occupancy endpoint
        const res = await fetch('https://pushforrecovery.com/api/public/sober-living/impact');
        if (res.ok) {
          const data = await res.json();
          const house = extractMensHouse(data?.houses || data?.residences || []);
          if (!cancelled && house && house.capacityBeds > 0) {
            setMensOccupancy(house);
            setLoadingOccupancy(false);
            return;
          }
        }
      } catch {
        // Fallback to LRS impact-sync below
      }
      try {
        const res2 = await fetch('/api/impact-sync');
        if (res2.ok) {
          const data2 = await res2.json();
          const house2 = extractMensHouse(data2?.houses || []);
          if (!cancelled && house2 && house2.capacityBeds > 0) {
            setMensOccupancy(house2);
          }
        }
      } catch {
        // Non-blocking
      } finally {
        if (!cancelled) setLoadingOccupancy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="space-y-24 py-12">
      <SEOHead
        title="Made for More Recovery Residence | Level II NARR & ORH Certified"
        description="Explore Made for More: premier Level II monitored recovery housing in Chillicothe, Ohio for men and women. Separate wings, peer governance, random drug screening, and flexible vocational earn-while-you-heal work model."
        canonicalPath="/made-for-more"
        breadcrumbs={[
          { name: "Home", item: "/" },
          { name: "Made for More", item: "/made-for-more" },
        ]}
        keywords={[
          "Made for More recovery residence",
          "Level II recovery house Chillicothe",
          "NARR Standard 3.0 Ohio",
          "Ohio Recovery Housing certified Level 2",
          "men sober living Chillicothe",
          "women sober living Chillicothe",
          "structured recovery home Ross County",
        ]}
      />
      {/* Hero Showcase */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-amber-500/10 border border-amber-500/30 text-xs font-semibold text-amber-400">
              <Sparkles className="w-4 h-4 text-amber-500" />
              <span>Inaugural Level II Sober Living Residence</span>
            </div>

            <div className="flex items-center gap-4">
              <img
                src="/assets/made-for-more-logo.png"
                alt="Made for More Logo"
                className="h-16 w-auto object-contain"
              />
              <div>
                <h1 className="text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
                  Made for More
                </h1>
                <p className="text-sm font-semibold text-amber-400 uppercase tracking-wider">
                  Men's & Women's Recovery Residences
                </p>
              </div>
            </div>

            <p className="text-lg text-slate-300 leading-relaxed">
              {siteConfig.firstHome.description}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-amber-500/30 text-xs font-medium text-amber-300">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                NARR Level II Monitored
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-amber-500/30 text-xs font-medium text-amber-300">
                <ShieldCheck className="w-4 h-4 text-amber-400" />
                Ohio Recovery Housing Certified
              </span>
              <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-800 border border-emerald-500/30 text-xs font-medium text-emerald-400">
                <Users className="w-4 h-4 text-emerald-400" />
                Separate Men & Women Tracks
              </span>
              {mensOccupancy && (
                <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-950/70 border border-emerald-500/40 text-xs font-semibold text-emerald-300">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                  Men's House: {mensOccupancy.availableBeds} {mensOccupancy.availableBeds === 1 ? 'Bed' : 'Beds'} Available ({mensOccupancy.occupiedBeds}/{mensOccupancy.capacityBeds} Filled)
                </span>
              )}
            </div>

            <div className="flex flex-col sm:flex-row gap-4 pt-4">
              <Link
                to="/admissions"
                className="inline-flex items-center justify-center gap-2 px-7 py-3.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-sm shadow-lg transition"
              >
                <span>Apply to Made for More</span>
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                to="/contact"
                className="inline-flex items-center justify-center gap-2 px-6 py-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-semibold text-sm border border-slate-700 transition"
              >
                <span>Schedule a Residence Tour</span>
              </Link>
            </div>
          </div>

          {/* Chillicothe Community Photo Showcase (Residence exterior kept private) */}
          <div className="lg:col-span-5">
            <div className="relative rounded-3xl overflow-hidden border-2 border-amber-600/40 shadow-2xl bg-slate-900 group">
              <img
                src="/assets/chillicothe-paint-street.jpg"
                alt="Historic Downtown Chillicothe, Ohio — Serving Ross County Recovery"
                className="w-full h-full object-cover max-h-[580px] group-hover:scale-105 transition-transform duration-700"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-slate-950 via-slate-950/20 to-transparent"></div>
              
              <div className="absolute bottom-6 left-6 right-6 space-y-2">
                <span className="px-3 py-1 rounded-full text-xs font-bold bg-amber-600 text-white uppercase tracking-wider">
                  Safe • Sober • Spiritual • Homelike
                </span>
                <h3 className="text-xl font-bold text-white">A Dignified Place to Heal</h3>
                <p className="text-xs text-slate-300">
                  Located in Chillicothe / Ross County, Ohio. To protect resident privacy and safety, exterior photos and street addresses of our homes are shared only during the admissions process.
                </p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Separate Men's and Women's Programs */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="text-center max-w-3xl mx-auto mb-12">
          <span className="text-xs font-bold uppercase tracking-widest text-phoenix-400">
            Tailored Brotherhood & Sisterhood
          </span>
          <h2 className="mt-2 text-3xl sm:text-4xl font-extrabold text-white">
            Separate Men's & Women's Sober Living Tracks
          </h2>
          <p className="mt-3 text-slate-400 text-sm sm:text-base">
            While united under the Life Recovery Society mission, our men's and women's residences maintain separate accommodations and distinct community programming.
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
          {/* Men's Track */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-8 hover:border-phoenix-500/50 transition space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-phoenix-600/20 text-phoenix-400 flex items-center justify-center font-bold text-xl border border-phoenix-500/30">
                  M
                </div>
                <div>
                  <h3 className="text-2xl font-bold text-white">Men's Residence Track</h3>
                  <p className="text-xs text-phoenix-400 font-medium">Brotherhood, Purpose & Accountability</p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-slate-800 text-xs font-semibold text-slate-300">
                Level II Monitored
              </span>
            </div>

            {/* Live Bed Occupancy from PUSH for Recovery */}
            <div className="rounded-2xl bg-slate-950/90 border border-slate-800 p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <BedDouble className="w-4 h-4 text-emerald-400" />
                  <span>Live Bed Availability</span>
                </div>
                {loadingOccupancy ? (
                  <span className="text-[11px] text-slate-500">Checking PUSH for Recovery…</span>
                ) : mensOccupancy ? (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${
                      mensOccupancy.availableBeds > 0
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-amber-500/15 text-amber-300 border border-amber-500/30'
                    }`}
                  >
                    {mensOccupancy.availableBeds > 0
                      ? `${mensOccupancy.availableBeds} ${mensOccupancy.availableBeds === 1 ? 'Bed' : 'Beds'} Available`
                      : 'Waitlist Open'}
                  </span>
                ) : (
                  <span className="text-[11px] text-slate-400">Call for current openings</span>
                )}
              </div>

              {mensOccupancy && (
                <>
                  <div className="flex items-baseline justify-between text-sm">
                    <div>
                      <span className="text-2xl font-extrabold text-white">{mensOccupancy.occupiedBeds}</span>
                      <span className="text-slate-400 font-semibold"> / {mensOccupancy.capacityBeds} Total Beds Occupied</span>
                    </div>
                    <span className="text-xs font-semibold text-slate-400">{mensOccupancy.occupancyPercent}% Filled</span>
                  </div>
                  <div className="w-full h-2.5 rounded-full bg-slate-800 overflow-hidden">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-emerald-500 to-teal-400 transition-all duration-500"
                      style={{ width: `${Math.min(100, Math.max(0, mensOccupancy.occupancyPercent))}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>{mensOccupancy.name}{mensOccupancy.roomsCount ? ` · ${mensOccupancy.roomsCount} Rooms Configured` : ''}</span>
                    <span>Synced live with PUSH for Recovery</span>
                  </div>
                </>
              )}
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">
              Designed to help men conquer addiction, take ownership of their lives, and restore their roles as fathers, sons, and leaders in society.
            </p>

            <div className="space-y-3 pt-2 text-xs text-slate-300">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-phoenix-500 shrink-0" />
                <span>Male Peer Recovery Leader & live-in house leadership</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-phoenix-500 shrink-0" />
                <span>Weekly Men's Life Group & Bible study sessions</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-phoenix-500 shrink-0" />
                <span>Mentorship focused on vocational skills, fatherhood & work ethic</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-phoenix-500 shrink-0" />
                <span>Strong brotherhood culture centered on truth and vulnerability</span>
              </div>
            </div>

            <Link
              to="/admissions?track=mens"
              className="inline-flex items-center gap-2 text-xs font-semibold text-phoenix-400 hover:text-phoenix-300 pt-2"
            >
              <span>Apply for Men's Residence Track</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>

          {/* Women's Track */}
          <div className="bg-slate-900/90 border border-slate-800 rounded-3xl p-8 hover:border-amber-500/50 transition space-y-6">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-amber-600/20 text-amber-400 flex items-center justify-center font-bold text-xl border border-amber-500/30">
                  W
                </div>
                <div>
                  <h3 className="text-2xl font-bold text-white">Women's Residence Track</h3>
                  <p className="text-xs text-amber-400 font-medium">Sisterhood, Healing & Dignity</p>
                </div>
              </div>
              <span className="px-3 py-1 rounded-full bg-slate-800 text-xs font-semibold text-slate-300">
                Level II Monitored
              </span>
            </div>

            <p className="text-sm text-slate-300 leading-relaxed">
              A peaceful, trauma-informed sanctuary enabling women to heal from emotional wounds, rebuild confidence, and reclaim their God-given identity.
            </p>

            <div className="space-y-3 pt-2 text-xs text-slate-300">
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Female Peer Recovery Leader & live-in house leadership</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Trauma-informed sisterhood meetings & emotional healing circles</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Focus on maternal reunification, boundary-setting & self-worth</span>
              </div>
              <div className="flex items-center gap-2.5">
                <CheckCircle2 className="w-4 h-4 text-amber-500 shrink-0" />
                <span>Warm, safe domestic environment honoring dignity and privacy</span>
              </div>
            </div>

            <Link
              to="/admissions?track=womens"
              className="inline-flex items-center gap-2 text-xs font-semibold text-amber-400 hover:text-amber-300 pt-2"
            >
              <span>Apply for Women's Residence Track</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        </div>
      </section>

      {/* Level II Standards & Daily Rhythm */}
      <section className="bg-slate-950 py-16 border-y border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <span className="text-xs font-bold uppercase tracking-widest text-emerald-400">
              Structured & Safe
            </span>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-white">
              What Defines a Level II Recovery Residence?
            </h2>
            <p className="text-slate-400 text-sm">
              According to NARR and Ohio Recovery Housing standards, Level II homes provide monitored, community-governed sober living.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-8">
            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-phoenix-600/20 text-phoenix-400 flex items-center justify-center">
                <Shield className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-white">Monitored Accountability</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Live-in house manager or senior peer leader on site. Random urine toxicology screenings and alcohol breathalyzers to protect resident sobriety.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-amber-600/20 text-amber-400 flex items-center justify-center">
                <Users className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-white">Peer Governance & Rhythm</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Weekly house meetings, shared chores, curfew guidelines, and active attendance at 12-step or faith-based recovery meetings each week.
              </p>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <div className="w-10 h-10 rounded-xl bg-emerald-600/20 text-emerald-400 flex items-center justify-center">
                <Briefcase className="w-5 h-5" />
              </div>
              <h3 className="text-lg font-bold text-white">Flexible Work & Income</h3>
              <p className="text-xs text-slate-300 leading-relaxed">
                Residents are encouraged and equipped to work, attend school, or volunteer. We assist in scheduling employment that never collides with recovery obligations.
              </p>
            </div>
          </div>

          {/* Daily Rhythm Timeline */}
          <div className="mt-12 bg-slate-900/80 border border-slate-800 rounded-2xl p-8">
            <div className="flex items-center gap-3 mb-6">
              <Clock className="w-6 h-6 text-amber-400" />
              <h3 className="text-xl font-bold text-white">A Day in the Life at Made for More</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs text-slate-300">
              <div className="border-l-2 border-phoenix-500 pl-4 py-1">
                <strong className="block text-white text-sm mb-1">Morning: Center & Plan</strong>
                Personal devotions or reflection, coffee in the communal kitchen, chore completion, and departure for work or outpatient treatment.
              </div>
              <div className="border-l-2 border-amber-500 pl-4 py-1">
                <strong className="block text-white text-sm mb-1">Afternoon: Purpose & Vocation</strong>
                Work shifts with partner employers, vocational training, educational classes, or community volunteering.
              </div>
              <div className="border-l-2 border-emerald-500 pl-4 py-1">
                <strong className="block text-white text-sm mb-1">Evening: Family Dinner & Meetings</strong>
                Shared community meal, recovery meeting attendance (Celebrate Recovery, AA/NA, or faith group), and peer fellowship.
              </div>
              <div className="border-l-2 border-blue-500 pl-4 py-1">
                <strong className="block text-white text-sm mb-1">Night: Curfew & Rest</strong>
                Check-in with house manager, quiet reflection, reading, and peaceful rest in a safe, drug-free home.
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* CTA Box */}
      <section className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 text-center space-y-6">
        <h2 className="text-3xl font-extrabold text-white">
          Begin Your Residency Journey Today
        </h2>
        <p className="text-slate-300 text-sm sm:text-base">
          Spaces are limited to maintain our high staff-to-resident ratio and homelike setting. Submit an inquiry or application online now.
        </p>
        <Link
          to="/admissions"
          className="inline-flex items-center gap-2 px-8 py-4 rounded-xl bg-gradient-to-r from-phoenix-600 to-amber-600 hover:from-phoenix-500 hover:to-amber-500 text-white font-bold text-sm shadow-xl transition"
        >
          <span>Complete Resident Application</span>
          <ArrowRight className="w-4 h-4" />
        </Link>
      </section>
    </div>
  );
};
