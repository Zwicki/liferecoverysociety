import type { Config, Context } from "@netlify/functions";
import { getStore } from "@netlify/blobs";
import crypto from "node:crypto";
import pushForRecoveryJson from "../../src/data/pushForRecoveryData.json";
import hopeDealersJson from "../../src/data/hopeDealersData.json";

const STORE_NAME = "community-impact";
const DATA_KEY = "live-impact-records";

const FIREBASE_PROJECT_ID = "gen-lang-client-0262683249";
const FIREBASE_CERTS_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const SUPER_ADMIN_EMAIL = "rfannin25@gmail.com";

let cachedCerts: Record<string, string> | null = null;
let cachedCertsExpiresAt = 0;

async function getFirebaseCerts(): Promise<Record<string, string>> {
  const now = Date.now();
  if (cachedCerts && now < cachedCertsExpiresAt) {
    return cachedCerts;
  }
  const res = await fetch(FIREBASE_CERTS_URL);
  if (!res.ok) {
    throw new Error(`Failed to fetch Google Firebase certs (${res.status})`);
  }
  const cacheControl = res.headers.get("cache-control") || "";
  const maxAgeMatch = cacheControl.match(/max-age=(\d+)/i);
  const maxAgeSec = maxAgeMatch ? Number(maxAgeMatch[1]) : 3600;
  cachedCerts = (await res.json()) as Record<string, string>;
  cachedCertsExpiresAt = now + maxAgeSec * 1000;
  return cachedCerts;
}

interface VerifiedFirebaseClaims {
  sub: string;
  email?: string;
  email_verified?: boolean;
  aud: string;
  iss: string;
  exp: number;
  iat?: number;
}

async function verifyFirebaseIdToken(
  token: string
): Promise<VerifiedFirebaseClaims | null> {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [headerB64, payloadB64, sigB64] = parts;

    const header = JSON.parse(
      Buffer.from(headerB64, "base64url").toString("utf8")
    ) as { alg?: string; kid?: string };
    if (header.alg !== "RS256" || !header.kid) return null;

    const certs = await getFirebaseCerts();
    let certPem = certs[header.kid];
    if (!certPem) {
      // Force refresh once in case of key rotation
      cachedCertsExpiresAt = 0;
      const refreshed = await getFirebaseCerts();
      certPem = refreshed[header.kid];
    }
    if (!certPem) return null;

    const verifier = crypto.createVerify("RSA-SHA256");
    verifier.update(`${headerB64}.${payloadB64}`);
    verifier.end();
    const signatureValid = verifier.verify(
      certPem,
      Buffer.from(sigB64, "base64url")
    );
    if (!signatureValid) return null;

    const claims = JSON.parse(
      Buffer.from(payloadB64, "base64url").toString("utf8")
    ) as VerifiedFirebaseClaims;

    const nowSec = Math.floor(Date.now() / 1000);
    if (claims.aud !== FIREBASE_PROJECT_ID) return null;
    if (claims.iss !== `https://securetoken.google.com/${FIREBASE_PROJECT_ID}`)
      return null;
    if (typeof claims.exp !== "number" || claims.exp <= nowSec) return null;
    if (!claims.sub || typeof claims.sub !== "string") return null;

    return claims;
  } catch {
    return null;
  }
}

function timingSafeEqualString(a: string, b: string): boolean {
  if (!a || !b) return false;
  const hashA = crypto.createHash("sha256").update(a).digest();
  const hashB = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

async function authorizePostRequest(
  req: Request
): Promise<{ authorized: boolean; status?: 401 | 403; error?: string }> {
  const bridgeHeader = (
    req.headers.get("x-ecosystem-bridge-key") ||
    req.headers.get("x-impact-sync-key") ||
    ""
  ).trim();

  const expectedSecrets = [
    process.env.ECOSYSTEM_BRIDGE_SECRET?.trim() || "",
    process.env.IMPACT_SYNC_SECRET?.trim() || "",
  ].filter(Boolean);

  if (bridgeHeader && expectedSecrets.length > 0) {
    for (const secret of expectedSecrets) {
      if (timingSafeEqualString(bridgeHeader, secret)) {
        return { authorized: true };
      }
    }
    return {
      authorized: false,
      status: 401,
      error: "Invalid ecosystem bridge key.",
    };
  }

  const authHeader = req.headers.get("authorization") || "";
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return {
      authorized: false,
      status: 401,
      error: "Authentication required for impact sync updates.",
    };
  }

  const claims = await verifyFirebaseIdToken(match[1].trim());
  if (!claims) {
    return {
      authorized: false,
      status: 401,
      error: "Invalid or expired Firebase Auth ID token.",
    };
  }

  const email = String(claims.email || "")
    .trim()
    .toLowerCase();
  if (email !== SUPER_ADMIN_EMAIL || claims.email_verified !== true) {
    return {
      authorized: false,
      status: 403,
      error: "SuperAdmin privileges with verified email are required.",
    };
  }

  return { authorized: true };
}

const ANONYMIZED_RECIPIENT_PATTERN =
  /^(Community Participant|Resident Participant|Resident|Participant)\s*#\d+$/i;

function createRecipientAnonymizer() {
  const aliasMap = new Map<string, string>();
  const usedAliases = new Set<string>();
  let nextResidentCounter = 1;
  let nextCommunityCounter = 1;

  return (rawName: unknown, isResident: boolean, fallbackId?: string): string => {
    const trimmed = String(rawName || "").trim();
    if (ANONYMIZED_RECIPIENT_PATTERN.test(trimmed)) {
      usedAliases.add(trimmed.toLowerCase());
      return trimmed;
    }
    const key = `${isResident ? "res" : "com"}:${
      trimmed ? trimmed.toLowerCase() : String(fallbackId || "")
    }`;
    if (aliasMap.has(key)) {
      return aliasMap.get(key)!;
    }
    let label = "";
    if (isResident) {
      do {
        label = `Resident Participant #${nextResidentCounter++}`;
      } while (usedAliases.has(label.toLowerCase()));
    } else {
      do {
        label = `Community Participant #${nextCommunityCounter++}`;
      } while (usedAliases.has(label.toLowerCase()));
    }
    usedAliases.add(label.toLowerCase());
    aliasMap.set(key, label);
    return label;
  };
}

function finiteNonNegativeNumber(val: unknown, fallback: number): number {
  return typeof val === "number" && Number.isFinite(val) && val >= 0
    ? val
    : fallback;
}

function redactFreeTextPii(val: unknown, fallback = ""): string {
  const raw = typeof val === "string" ? val : "";
  if (!raw.trim()) return fallback;
  return raw
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[redacted]")
    .replace(/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/g, "[redacted]")
    .replace(/\b\d{3}-\d{2}-\d{4}\b/g, "[redacted]")
    .trim() || fallback;
}

function redactPublicPiiText(val: unknown, fallback = ""): string {
  if (typeof val !== "string") return fallback;
  const trimmed = val.trim();
  if (!trimmed) return fallback;
  const cleaned = redactFreeTextPii(trimmed, "")
    .replace(
      /\b\d{1,6}\s+(?:[A-Za-z0-9.'-]+\s+){0,4}(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Blvd|Boulevard|Ct|Court|Way|Pl|Place|Cir|Circle|Pkwy|Parkway|Trl|Trail|Ter|Terrace|Pike|Hwy|Highway|Alley)\b\.?/gi,
      ""
    )
    .replace(/\b(?:Apt|Apartment|Suite|Ste|Unit|Lot|#)\s*[A-Za-z0-9-]+\b,?\s*/gi, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
  return cleaned || fallback;
}

function scrubStreetLine(raw: unknown, fallback: string): string {
  const cleaned = redactPublicPiiText(typeof raw === "string" ? raw : "", "")
    .replace(/\b\d{1,6}\s+(?=[A-Za-z])/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/^,\s*|,\s*$/g, "")
    .trim();
  return cleaned || fallback;
}

function sanitizeSafeHouseId(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed) return "";
  if (/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i.test(trimmed)) return "";
  if (/(?:\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}\b/.test(trimmed)) return "";
  if (/\b\d{3}-\d{2}-\d{4}\b/.test(trimmed)) return "";
  return /^[a-zA-Z0-9_-]{1,64}$/.test(trimmed) ? trimmed : "";
}

function sanitizeSafeIsoTimestamp(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  if (
    !/^\d{4}-\d{2}-\d{2}(?:T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?)?$/.test(
      trimmed
    )
  ) {
    return undefined;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? trimmed : undefined;
}

function normalizeIsoDateOnly(rawDate: unknown, fallbackRaw?: unknown): string {
  const tryExtract = (v: unknown): string | null => {
    if (typeof v !== "string") return null;
    const m = v.trim().match(/^(\d{4}-\d{2}-\d{2})(?:$|T|\s)/);
    if (!m) return null;
    const d = new Date(`${m[1]}T00:00:00.000Z`);
    return Number.isNaN(d.getTime()) ? null : m[1];
  };
  return (
    tryExtract(rawDate) ||
    tryExtract(fallbackRaw) ||
    new Date().toISOString().slice(0, 10)
  );
}

function sanitizeGpsPath(raw: unknown): [number, number][] {
  if (!Array.isArray(raw)) return [];
  const valid: [number, number][] = [];
  for (const pt of raw) {
    if (
      Array.isArray(pt) &&
      pt.length >= 2 &&
      typeof pt[0] === "number" &&
      typeof pt[1] === "number" &&
      Number.isFinite(pt[0]) &&
      Number.isFinite(pt[1]) &&
      pt[0] >= -90 &&
      pt[0] <= 90 &&
      pt[1] >= -180 &&
      pt[1] <= 180
    ) {
      valid.push([pt[0], pt[1]]);
    }
  }
  return valid;
}

// Normalize incoming service record from PUSH for Recovery (zero-PHI)
function normalizePushService(
  s: any,
  anonymizeRecipient = createRecipientAnonymizer()
) {
  const isResident =
    s.recipientType === "resident" || s.recipientType === "recovery_resident";
  let cat = s.serviceCategory || "other";
  if (cat === "peer_support") cat = "peer_recovery_support";
  if (cat === "recreation_social") cat = "recovery_recreation_social";

  const durationMin = finiteNonNegativeNumber(s.durationMinutes, 60);
  const directHrs = Math.round((durationMin / 60) * 10) / 10;
  const providersCount =
    Array.isArray(s.providers) && s.providers.length > 0
      ? s.providers.length
      : 1;
  const volHrs = finiteNonNegativeNumber(
    s.volunteerHours,
    Math.round((durationMin / 60) * providersCount * 10) / 10
  );

  return {
    id: String(s.id || ""),
    recipientType: isResident ? "resident" : "community_member",
    recipientName: anonymizeRecipient(
      s.recipientName,
      isResident,
      String(s.id || "")
    ),
    houseId: sanitizeSafeHouseId(s.houseId),
    houseName: scrubStreetLine(
      typeof s.houseName === "string" && s.houseName.trim()
        ? s.houseName
        : String(s.location || "").includes("Made for More")
        ? "Mens Made for More House"
        : "",
      typeof s.houseName === "string" && s.houseName.trim()
        ? "Recovery Residence"
        : ""
    ),
    serviceCategory: redactPublicPiiText(cat, "other"),
    serviceTitle: redactPublicPiiText(s.serviceTitle, "Community Service Activity"),
    serviceDate: normalizeIsoDateOnly(s.serviceDate, s.createdAt),
    durationMinutes: durationMin,
    directHours: directHrs,
    volunteerHours: volHrs,
    providerName: "LRS Recovery Staff",
    fundingSource: redactPublicPiiText(s.fundingSource, "Program Supported"),
    outcomeStatus: redactPublicPiiText(s.outcomeStatus, "completed"),
    milestoneAchieved:
      typeof s.milestoneAchieved === "string"
        ? redactPublicPiiText(s.milestoneAchieved)
        : "",
    location: scrubStreetLine(s.location, "Chillicothe Community Corridor"),
  };
}

// Normalize incoming walk session from Hope Dealers (zero-PII)
function normalizeHopeWalk(w: any) {
  const durationMin = finiteNonNegativeNumber(w.durationMinutes, 90);
  const rawMembersCount =
    Array.isArray(w.groupMembers) && w.groupMembers.length > 0
      ? w.groupMembers.length
      : 1;
  const groupSize =
    typeof w.groupSize === "number" &&
    Number.isFinite(w.groupSize) &&
    w.groupSize > 0
      ? w.groupSize
      : rawMembersCount;
  const volHrs = finiteNonNegativeNumber(
    w.volunteerHours,
    Math.round((durationMin / 60) * groupSize * 10) / 10
  );
  const scrubbedStreets = Array.isArray(w.streetsWalked)
    ? w.streetsWalked
        .map((st: unknown) => scrubStreetLine(st, "East 7th Street"))
        .filter(Boolean)
    : ["East 7th Street"];

  const safeDate = normalizeIsoDateOnly(w.date, w.startTime);
  const safeStartTime =
    sanitizeSafeIsoTimestamp(w.startTime) || `${safeDate}T00:00:00.000Z`;
  const safeEndTime = sanitizeSafeIsoTimestamp(w.endTime);

  return {
    id: String(w.id || ""),
    date: safeDate,
    startTime: safeStartTime,
    ...(safeEndTime ? { endTime: safeEndTime } : {}),
    durationMinutes: durationMin,
    recorderName: "Hope Dealers Outreach Team",
    groupMembers: ["Hope Dealers Team"],
    groupSize: groupSize,
    volunteerHours: volHrs,
    milesWalked: finiteNonNegativeNumber(w.milesWalked, 1.1),
    streetsWalked:
      scrubbedStreets.length > 0 ? scrubbedStreets : ["East 7th Street"],
    gpsPath: sanitizeGpsPath(w.gpsPath),
    interactionsCount: finiteNonNegativeNumber(w.interactionsCount, 0),
    prayersCount: finiteNonNegativeNumber(w.prayersCount, 0),
    serviceLinkagesCount: finiteNonNegativeNumber(w.serviceLinkagesCount, 0),
    trashBagsCount: finiteNonNegativeNumber(w.trashBagsCount, 0),
    trashWeightLbs: finiteNonNegativeNumber(w.trashWeightLbs, 0),
  };
}

// Normalize incoming encounter pin from Hope Dealers (zero-PII, no crisis narratives or street numbers)
function normalizeHopePin(p: any) {
  const rawName = String(p.firstName || "").trim();
  const isGroup =
    /group|people|couple|family|friends|several|two|men|women|neighbors/i.test(
      rawName
    ) || Number(p.peopleCount || 1) > 1;
  const type = p.type === "service" || p.type === "both" ? p.type : "prayer";
  const street = scrubStreetLine(p.streetName, "Chillicothe Outreach Corridor");

  let description = "Prayed together and offered encouragement.";
  if (type === "service") {
    description = "Connected neighbor with community support resources.";
  } else if (type === "both") {
    description = "Prayed together and provided community resource linkage.";
  }

  return {
    id: String(p.id || ""),
    walkId: String(p.walkId || ""),
    timestamp: sanitizeSafeIsoTimestamp(p.timestamp) || "",
    lat: Number(p.lat) || 39.3331,
    lng: Number(p.lng) || -82.9824,
    streetName: street,
    firstName: isGroup ? "Group of Neighbors" : "Community Neighbor",
    description,
    type,
    needCategories: Array.isArray(p.needCategories)
      ? p.needCategories
          .filter(
            (c: unknown): c is string =>
              typeof c === "string" && /^[a-z0-9_]+$/i.test(c.trim())
          )
          .map((c: string) => c.trim())
      : [],
    loggedByRecorder: "Hope Dealers Team",
    groupMembers: ["Hope Dealers Team"],
  };
}

// Normalize recovery residence house (zero-PHI, generic corridor address)
function normalizeResidenceHouse(h: any) {
  const rawGender = String(h.gender || "").trim().toLowerCase();
  const gender =
    rawGender === "womens" || rawGender === "women" || rawGender === "female"
      ? "womens"
      : rawGender === "coed"
      ? "coed"
      : "mens";
  const rawAddr = String(h.address || "").trim();
  const safeAddress =
    !rawAddr || /^\d+\s+/.test(rawAddr) || /caldwell/i.test(rawAddr)
      ? "Chillicothe Community Corridor"
      : scrubStreetLine(rawAddr, "Chillicothe Community Corridor");
  const defaultHouseName =
    gender === "womens"
      ? "Womens Made for More House"
      : "Mens Made for More House";
  const safeName = scrubStreetLine(h.name, defaultHouseName);
  const active = h.active ?? true;

  const capacityBeds = Number(h.capacityBeds ?? h.bedCapacity) || 5;
  const currentResidents = Math.max(
    Number(h.currentResidents ?? 0) || 0,
    Number(h.occupiedBeds ?? 0) || 0,
    Number(h.currentOccupancy ?? 0) || 0
  );
  const availableBeds =
    typeof h.availableBeds === "number" && Number.isFinite(h.availableBeds)
      ? Math.max(0, h.availableBeds)
      : Math.max(0, capacityBeds - currentResidents);
  const occupancyPercent =
    typeof h.occupancyPercent === "number" && Number.isFinite(h.occupancyPercent)
      ? Math.max(0, Math.min(100, Math.round(h.occupancyPercent)))
      : capacityBeds > 0
      ? Math.round((currentResidents / capacityBeds) * 100)
      : 0;

  return {
    id: String(h.id || ""),
    name: safeName,
    shortName: scrubStreetLine(
      h.shortName,
      gender === "womens" ? "Women's House" : "Men's House"
    ),
    gender,
    narrLevel: redactFreeTextPii(h.narrLevel, "Level II"),
    standard: redactFreeTextPii(h.standard, "NARR Std 8 & ORH"),
    address: safeAddress,
    city: scrubStreetLine(h.city, "Chillicothe"),
    state: redactFreeTextPii(h.state, "OH"),
    capacityBeds,
    occupiedBeds: currentResidents,
    availableBeds,
    occupancyPercent,
    roomsCount: Number(h.roomsCount ?? 0) || 0,
    currentResidents,
    active,
    notes:
      active === false
        ? "Planned Level II monitored sober living residence in Chillicothe, Ohio."
        : gender === "womens"
        ? "Level II women's recovery living track under active community capital development and resident admissions intake."
        : gender === "coed"
        ? "Certified Level II monitored co-ed recovery residence in Chillicothe, Ohio."
        : "Certified Level II monitored sober living with peer governance, random drug testing, and workforce coaching.",
  };
}

const INITIAL_WALKS = (
  hopeDealersJson.walks && hopeDealersJson.walks.length > 0
    ? hopeDealersJson.walks
    : [
        {
          id: "walk-1",
          date: "2026-11-14",
          startTime: "2026-11-14T10:00:00.000Z",
          endTime: "2026-11-14T11:30:00.000Z",
          durationMinutes: 90,
          recorderName: "Hope Dealers Outreach Team",
          groupMembers: ["Hope Dealers Team"],
          groupSize: 2,
          volunteerHours: 3.0,
          milesWalked: 1.1,
          streetsWalked: [
            "East 7th Street",
            "South Hickory Street",
            "East 5th Street",
          ],
          gpsPath: [
            [39.32878, -82.9815],
            [39.32878, -82.9776],
            [39.3308, -82.9776],
            [39.3308, -82.973],
          ],
          interactionsCount: 2,
          prayersCount: 1,
          serviceLinkagesCount: 0,
          trashBagsCount: 1,
          trashWeightLbs: 12,
        },
      ]
).map(normalizeHopeWalk);

const INITIAL_PINS = (
  hopeDealersJson.pins && hopeDealersJson.pins.length > 0
    ? hopeDealersJson.pins
    : [
        {
          id: "pin-1794736086077",
          walkId: "walk-1",
          timestamp: "2026-11-14T10:45:00.000Z",
          lat: 39.32878,
          lng: -82.9776,
          streetName: "East 7th Street",
          firstName: "Community Neighbor",
          description: "Prayed together and offered encouragement.",
          type: "prayer",
          needCategories: [],
          loggedByRecorder: "Hope Dealers Team",
          groupMembers: ["Hope Dealers Team"],
        },
      ]
).map(normalizeHopePin);

const INITIAL_HOUSES = (
  Array.isArray(pushForRecoveryJson.residences) &&
  pushForRecoveryJson.residences.length > 0
    ? pushForRecoveryJson.residences
    : [
        {
          id: "res_hope_main",
          name: "Mens Made for More House",
          shortName: "Men's House",
          gender: "mens",
          narrLevel: "Level II",
          standard: "NARR Std 8 & ORH",
          address: "Chillicothe Community Corridor",
          city: "Chillicothe",
          state: "OH",
          capacityBeds: 6,
          currentResidents: 1,
          active: true,
        },
        {
          id: "res_hope_womens",
          name: "Womens Made for More House",
          shortName: "Women's House",
          gender: "womens",
          narrLevel: "Level II",
          standard: "NARR Std 8 & ORH",
          address: "Chillicothe Community Corridor",
          city: "Chillicothe",
          state: "OH",
          capacityBeds: 6,
          currentResidents: 0,
          active: true,
        },
      ]
).map(normalizeResidenceHouse);

const seedAnonymizer = createRecipientAnonymizer();
const INITIAL_SERVICES = Array.isArray(pushForRecoveryJson.services)
  ? (pushForRecoveryJson.services as any[]).map((s) =>
      normalizePushService(s, seedAnonymizer)
    )
  : [];

interface ImpactStoreData {
  updatedAt: string;
  walks: any[];
  pins: any[];
  services: any[];
  houses: any[];
}

function corsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers":
      "Content-Type, Authorization, X-Requested-With, X-Ecosystem-Bridge-Key, X-Impact-Sync-Key",
    "Content-Type": "application/json",
  };
}

// Active Upstream Live Synchronizer
async function fetchUpstreamLiveData(): Promise<{
  liveServices?: any[];
  liveHouses?: any[];
  liveWalks?: any[];
  livePins?: any[];
}> {
  const timeoutMs = 4500;
  const results: {
    liveServices?: any[];
    liveHouses?: any[];
    liveWalks?: any[];
    livePins?: any[];
  } = {};

  try {
    const fetchWithTimeout = async (url: string) => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) return null;
        return await response.json();
      } catch {
        return null;
      } finally {
        clearTimeout(timer);
      }
    };

    const pushImpactUrl =
      process.env.PUSH_IMPACT_URL ||
      "https://pushforrecovery.com/api/public/sober-living/impact";

    const [pushImpactData, hopeCloudData] = await Promise.allSettled([
      fetchWithTimeout(pushImpactUrl),
      fetchWithTimeout("https://hopedealers.net/.netlify/functions/cloud-state"),
    ]);

    // 1. Process PUSH zero-PHI Public Impact Feed ({ success, generatedAt, houses, services, summary })
    if (pushImpactData.status === "fulfilled" && pushImpactData.value) {
      const payload = pushImpactData.value;
      if (Array.isArray(payload.services) && payload.services.length > 0) {
        results.liveServices = payload.services;
      }
      const housesPayload = Array.isArray(payload.houses)
        ? payload.houses
        : Array.isArray(payload.residences)
        ? payload.residences
        : null;
      if (housesPayload && housesPayload.length > 0) {
        results.liveHouses = housesPayload;
      }
    }

    // 2. Process Hope Dealers Walks & Pins
    if (
      hopeCloudData.status === "fulfilled" &&
      hopeCloudData.value?.record
    ) {
      results.liveWalks = hopeCloudData.value.record.walks;
      results.livePins = hopeCloudData.value.record.pins;
    }
  } catch (err) {
    console.warn("Upstream live sync network error:", err);
  }

  return results;
}

async function getOrInitData(): Promise<ImpactStoreData> {
  const walkMap = new Map();
  INITIAL_WALKS.forEach((w) => walkMap.set(w.id, normalizeHopeWalk(w)));

  const pinMap = new Map();
  INITIAL_PINS.forEach((p) => pinMap.set(p.id, normalizeHopePin(p)));

  const serviceAnonymizer = createRecipientAnonymizer();
  const serviceMap = new Map();
  INITIAL_SERVICES.forEach((s: any) =>
    serviceMap.set(s.id, normalizePushService(s, serviceAnonymizer))
  );

  const houseMap = new Map();
  INITIAL_HOUSES.forEach((h: any) =>
    houseMap.set(h.id, normalizeResidenceHouse(h))
  );

  // 1. Read existing cached records from Netlify Blobs and ALWAYS normalize to scrub any legacy PII
  try {
    const store = getStore({ name: STORE_NAME, consistency: "strong" });
    const existing = (await store.get(DATA_KEY, {
      type: "json",
    })) as ImpactStoreData | null;

    if (existing) {
      (existing.walks || []).forEach((w) => {
        if (w?.id) walkMap.set(w.id, normalizeHopeWalk(w));
      });
      (existing.pins || []).forEach((p) => {
        if (p?.id) pinMap.set(p.id, normalizeHopePin(p));
      });
      (existing.services || []).forEach((s) => {
        if (s?.id)
          serviceMap.set(s.id, normalizePushService(s, serviceAnonymizer));
      });
      (existing.houses || []).forEach((h) => {
        if (h?.id) houseMap.set(h.id, normalizeResidenceHouse(h));
      });
    }
  } catch (err) {
    console.warn("Netlify Blobs read warning:", err);
  }

  // 2. Fetch live data from upstream sister platforms (pushforrecovery.com & hopedealers.net)
  const upstream = await fetchUpstreamLiveData();
  let hasNewUpstream = false;

  if (Array.isArray(upstream.liveServices) && upstream.liveServices.length > 0) {
    upstream.liveServices.forEach((s) => {
      if (s?.id) {
        serviceMap.set(s.id, normalizePushService(s, serviceAnonymizer));
        hasNewUpstream = true;
      }
    });
  }

  if (Array.isArray(upstream.liveHouses) && upstream.liveHouses.length > 0) {
    upstream.liveHouses.forEach((h) => {
      if (h?.id) {
        houseMap.set(h.id, normalizeResidenceHouse(h));
        hasNewUpstream = true;
      }
    });
  }

  if (Array.isArray(upstream.liveWalks) && upstream.liveWalks.length > 0) {
    upstream.liveWalks.forEach((w) => {
      if (w?.id) {
        walkMap.set(w.id, normalizeHopeWalk(w));
        hasNewUpstream = true;
      }
    });
  }

  if (Array.isArray(upstream.livePins) && upstream.livePins.length > 0) {
    upstream.livePins.forEach((p) => {
      if (p?.id) {
        pinMap.set(p.id, normalizeHopePin(p));
        hasNewUpstream = true;
      }
    });
  }

  const mergedData: ImpactStoreData = {
    updatedAt: new Date().toISOString(),
    walks: Array.from(walkMap.values()),
    pins: Array.from(pinMap.values()),
    services: Array.from(serviceMap.values()),
    houses: Array.from(houseMap.values()),
  };

  // 3. Persist back to Netlify Blobs if new data was detected
  if (hasNewUpstream) {
    try {
      const store = getStore({ name: STORE_NAME, consistency: "strong" });
      await store.setJSON(DATA_KEY, mergedData);
    } catch (saveErr) {
      console.warn("Netlify Blobs write warning:", saveErr);
    }
  }

  return mergedData;
}

export default async (req: Request, _context: Context) => {
  // 1. Handle CORS Preflight
  if (req.method === "OPTIONS") {
    return new Response(null, {
      status: 204,
      headers: corsHeaders(),
    });
  }

  // 2. GET: Return the latest live anonymized impact data
  if (req.method === "GET") {
    const data = await getOrInitData();
    return new Response(
      JSON.stringify({
        success: true,
        source: "live_community_impact",
        updatedAt: data.updatedAt,
        counts: {
          walks: data.walks.length,
          pins: data.pins.length,
          services: data.services.length,
          houses: data.houses.length,
        },
        walks: data.walks,
        pins: data.pins,
        services: data.services,
        houses: data.houses,
      }),
      {
        status: 200,
        headers: corsHeaders(),
      }
    );
  }

  // 3. POST: Gated webhook/sync push (requires valid bridge key OR verified SuperAdmin Firebase ID token)
  if (req.method === "POST") {
    const auth = await authorizePostRequest(req);
    if (!auth.authorized) {
      return new Response(
        JSON.stringify({
          success: false,
          error: auth.error || "Unauthorized",
        }),
        {
          status: auth.status || 401,
          headers: corsHeaders(),
        }
      );
    }

    try {
      let body: any;
      try {
        body = await req.json();
      } catch {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Invalid JSON request body.",
          }),
          {
            status: 400,
            headers: corsHeaders(),
          }
        );
      }

      if (!body || typeof body !== "object" || Array.isArray(body)) {
        return new Response(
          JSON.stringify({
            success: false,
            error: "Request body must be a non-null JSON object.",
          }),
          {
            status: 400,
            headers: corsHeaders(),
          }
        );
      }

      const current = await getOrInitData();

      const walkMap = new Map();
      current.walks.forEach((w) => walkMap.set(w.id, normalizeHopeWalk(w)));

      const pinMap = new Map();
      current.pins.forEach((p) => pinMap.set(p.id, normalizeHopePin(p)));

      const postAnonymizer = createRecipientAnonymizer();
      const serviceMap = new Map();
      current.services.forEach((s) =>
        serviceMap.set(s.id, normalizePushService(s, postAnonymizer))
      );

      const houseMap = new Map();
      current.houses.forEach((h) =>
        houseMap.set(h.id, normalizeResidenceHouse(h))
      );

      if (Array.isArray(body.walks)) {
        body.walks.forEach((w: any) => {
          if (w?.id) walkMap.set(w.id, normalizeHopeWalk(w));
        });
      } else if (body.walk && body.walk.id) {
        walkMap.set(body.walk.id, normalizeHopeWalk(body.walk));
      }

      if (Array.isArray(body.pins)) {
        body.pins.forEach((p: any) => {
          if (p?.id)
            pinMap.set(p.id, normalizeHopePin({ ...pinMap.get(p.id), ...p }));
        });
      } else if (body.pin && body.pin.id) {
        pinMap.set(
          body.pin.id,
          normalizeHopePin({ ...pinMap.get(body.pin.id), ...body.pin })
        );
      }

      if (Array.isArray(body.services)) {
        body.services.forEach((s: any) => {
          if (s?.id)
            serviceMap.set(s.id, normalizePushService(s, postAnonymizer));
        });
      } else if (body.service && body.service.id) {
        serviceMap.set(
          body.service.id,
          normalizePushService(body.service, postAnonymizer)
        );
      } else if (body.serviceRecord && body.serviceRecord.id) {
        serviceMap.set(
          body.serviceRecord.id,
          normalizePushService(body.serviceRecord, postAnonymizer)
        );
      }

      if (Array.isArray(body.houses)) {
        body.houses.forEach((h: any) => {
          if (h?.id)
            houseMap.set(
              h.id,
              normalizeResidenceHouse({ ...houseMap.get(h.id), ...h })
            );
        });
      }

      const nextData: ImpactStoreData = {
        updatedAt: new Date().toISOString(),
        walks: Array.from(walkMap.values()),
        pins: Array.from(pinMap.values()),
        services: Array.from(serviceMap.values()),
        houses: Array.from(houseMap.values()),
      };

      try {
        const store = getStore({ name: STORE_NAME, consistency: "strong" });
        await store.setJSON(DATA_KEY, nextData);
      } catch (saveErr) {
        console.error("Netlify Blobs write error:", saveErr);
      }

      return new Response(
        JSON.stringify({
          success: true,
          message:
            "Live impact data synchronized successfully without data loss.",
          updatedAt: nextData.updatedAt,
          counts: {
            walks: nextData.walks.length,
            pins: nextData.pins.length,
            services: nextData.services.length,
            houses: nextData.houses.length,
          },
        }),
        {
          status: 200,
          headers: corsHeaders(),
        }
      );
    } catch (err: any) {
      return new Response(
        JSON.stringify({
          success: false,
          error: err?.message || "Failed to process impact sync update",
        }),
        {
          status: 400,
          headers: corsHeaders(),
        }
      );
    }
  }

  return new Response("Method Not Allowed", {
    status: 405,
    headers: corsHeaders(),
  });
};

export const config: Config = {
  path: "/api/impact-sync",
};
