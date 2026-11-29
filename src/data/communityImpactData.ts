import { 
  WalkSession, 
  EncounterPin, 
  ResidentServiceRecord, 
  RecoveryResidenceHouse,
  ImmediateNeedsSummary 
} from '../types/communityImpact';
import pushForRecoveryJson from './pushForRecoveryData.json';
import hopeDealersJson from './hopeDealersData.json';

const ANONYMIZED_RECIPIENT_PATTERN =
  /^(Community Participant|Resident Participant|Resident|Participant)\s*#\d+$/i;
const recipientAliasMap = new Map<string, string>();
const usedRecipientAliases = new Set<string>();
let nextResidentCounter = 1;
let nextCommunityCounter = 1;

function anonymizeRecipientName(rawName: unknown, isResident: boolean, fallbackId?: string): string {
  const trimmed = String(rawName || '').trim();
  if (ANONYMIZED_RECIPIENT_PATTERN.test(trimmed)) {
    usedRecipientAliases.add(trimmed.toLowerCase());
    return trimmed;
  }
  const key = `${isResident ? 'res' : 'com'}:${trimmed ? trimmed.toLowerCase() : String(fallbackId || '')}`;
  if ((trimmed || fallbackId) && recipientAliasMap.has(key)) {
    return recipientAliasMap.get(key)!;
  }
  let label = '';
  if (isResident) {
    do {
      label = `Resident Participant #${nextResidentCounter++}`;
    } while (usedRecipientAliases.has(label.toLowerCase()));
  } else {
    do {
      label = `Community Participant #${nextCommunityCounter++}`;
    } while (usedRecipientAliases.has(label.toLowerCase()));
  }
  usedRecipientAliases.add(label.toLowerCase());
  if (trimmed || fallbackId) {
    recipientAliasMap.set(key, label);
  }
  return label;
}

// Normalize push service for frontend (zero-PHI)
function normalizeService(s: any): ResidentServiceRecord {
  const isResident = s.recipientType === 'resident' || s.recipientType === 'recovery_resident';
  let cat = s.serviceCategory || 'other';
  if (cat === 'peer_support') cat = 'peer_recovery_support';
  if (cat === 'recreation_social') cat = 'recovery_recreation_social';

  const durationMin = Number(s.durationMinutes) || 60;
  const directHrs = Math.round((durationMin / 60) * 10) / 10;
  const providersCount = Array.isArray(s.providers) && s.providers.length > 0 ? s.providers.length : 1;
  const volHrs = s.volunteerHours ?? (Math.round((durationMin / 60) * providersCount * 10) / 10);

  return {
    id: String(s.id || ''),
    recipientType: isResident ? 'resident' : 'community_member',
    recipientName: anonymizeRecipientName(s.recipientName, isResident, String(s.id || '')),
    houseId: s.houseId,
    houseName: s.houseName || (String(s.location || '').includes('Made for More') ? 'Mens Made for More House' : ''),
    serviceCategory: cat,
    serviceTitle: s.serviceTitle || 'Community Service Activity',
    serviceDate: s.serviceDate || (s.createdAt ? String(s.createdAt).slice(0, 10) : new Date().toISOString().slice(0, 10)),
    durationMinutes: durationMin,
    directHours: directHrs,
    volunteerHours: volHrs,
    providerName: 'LRS Recovery Staff',
    fundingSource: s.fundingSource || 'Program Supported',
    outcomeStatus: s.outcomeStatus || 'completed',
    milestoneAchieved: s.milestoneAchieved,
    location: s.location || 'Chillicothe Community Corridor',
  };
}

// Normalize walk for frontend (zero-PII)
function normalizeWalk(w: any): WalkSession {
  const durationMin = Number(w.durationMinutes) || 90;
  const rawMembersCount = Array.isArray(w.groupMembers) && w.groupMembers.length > 0 ? w.groupMembers.length : 1;
  const groupSize = Number(w.groupSize) || rawMembersCount;
  const volHrs = Number(w.volunteerHours) || Math.round((durationMin / 60) * groupSize * 10) / 10;

  return {
    id: String(w.id || ''),
    date: w.date || (w.startTime ? String(w.startTime).slice(0, 10) : '2026-11-14'),
    startTime: w.startTime || '2026-11-14T10:00:00.000Z',
    endTime: w.endTime,
    durationMinutes: durationMin,
    recorderName: 'Hope Dealers Outreach Team',
    groupMembers: ['Hope Dealers Team'],
    groupSize: groupSize,
    volunteerHours: volHrs,
    milesWalked: Number(w.milesWalked) || 1.1,
    streetsWalked: Array.isArray(w.streetsWalked) ? w.streetsWalked : ['East 7th Street'],
    gpsPath: Array.isArray(w.gpsPath) ? w.gpsPath : [],
    interactionsCount: Number(w.interactionsCount) || 0,
    prayersCount: Number(w.prayersCount) || 0,
    serviceLinkagesCount: Number(w.serviceLinkagesCount) || 0,
    trashBagsCount: Number(w.trashBagsCount) || 0,
    trashWeightLbs: Number(w.trashWeightLbs) || 0,
  };
}

// Normalize encounter pin for frontend (zero-PII, no crisis narratives or street numbers)
function normalizePin(p: any): EncounterPin {
  const rawName = String(p.firstName || '').trim();
  const isGroup =
    /group|people|couple|family|friends|several|two|men|women|neighbors/i.test(rawName) ||
    Number(p.peopleCount || 1) > 1;
  const type = p.type === 'service' || p.type === 'both' ? p.type : 'prayer';
  const street = String(p.streetName || '').replace(/^\s*\d+\s+/, '').trim() || 'Chillicothe Outreach Corridor';

  let description = 'Prayed together and offered encouragement.';
  if (type === 'service') {
    description = 'Connected neighbor with community support resources.';
  } else if (type === 'both') {
    description = 'Prayed together and provided community resource linkage.';
  }

  return {
    id: String(p.id || ''),
    walkId: String(p.walkId || ''),
    timestamp: String(p.timestamp || ''),
    lat: Number(p.lat) || 39.3331,
    lng: Number(p.lng) || -82.9824,
    streetName: street,
    firstName: isGroup ? 'Group of Neighbors' : 'Community Neighbor',
    description,
    type,
    needCategories: Array.isArray(p.needCategories) ? p.needCategories : [],
    loggedByRecorder: 'Hope Dealers Team',
    groupMembers: ['Hope Dealers Team'],
  };
}

// Normalize recovery residence house (zero-PHI, generic corridor address)
function normalizeHouse(h: any): RecoveryResidenceHouse {
  const rawGender = String(h.gender || '').trim().toLowerCase();
  const gender: 'mens' | 'womens' | 'coed' =
    rawGender === 'womens' || rawGender === 'women' || rawGender === 'female'
      ? 'womens'
      : rawGender === 'coed'
      ? 'coed'
      : 'mens';
  const rawAddr = String(h.address || '').trim();
  const safeAddress =
    !rawAddr || /^\d+\s+/.test(rawAddr) || /caldwell/i.test(rawAddr)
      ? 'Chillicothe Community Corridor'
      : rawAddr;
  const active = h.active ?? true;

  return {
    id: String(h.id || ''),
    name: String(h.name || (gender === 'womens' ? 'Womens Made for More House' : 'Mens Made for More House')),
    shortName: String(h.shortName || (gender === 'womens' ? "Women's House" : "Men's House")),
    gender,
    narrLevel: String(h.narrLevel || 'Level II'),
    standard: String(h.standard || 'NARR Std 8 & ORH'),
    address: safeAddress,
    city: String(h.city || 'Chillicothe'),
    state: String(h.state || 'OH'),
    capacityBeds: Number(h.capacityBeds ?? h.bedCapacity) || 6,
    currentResidents: Math.max(
      Number(h.currentResidents ?? 0) || 0,
      Number(h.occupiedBeds ?? 0) || 0,
      Number(h.currentOccupancy ?? 0) || 0
    ),
    active,
    notes:
      active === false
        ? 'Planned Level II monitored sober living residence in Chillicothe, Ohio.'
        : gender === 'womens'
        ? "Level II women's recovery living track under active community capital development and resident admissions intake."
        : gender === 'coed'
        ? 'Certified Level II monitored co-ed recovery residence in Chillicothe, Ohio.'
        : 'Certified Level II monitored sober living with peer governance, random drug testing, and workforce coaching.',
  };
}

// Hope Dealers Live Field Baseline
export const IMPACT_SEED_WALKS: WalkSession[] = 
  (hopeDealersJson.walks && hopeDealersJson.walks.length > 0)
    ? (hopeDealersJson.walks as any[]).map(normalizeWalk)
    : [];

export const IMPACT_SEED_PINS: EncounterPin[] = 
  (hopeDealersJson.pins && hopeDealersJson.pins.length > 0)
    ? (hopeDealersJson.pins as any[]).map(normalizePin)
    : [];

export const IMPACT_NEEDS_BREAKDOWN: ImmediateNeedsSummary = {
  foodWater: 0,
  shelterHousing: 0,
  detoxRecovery: 0,
  clothingHygiene: 0,
  medicalMental: 0,
  crisisSupport: 0,
  employmentId: 0,
};

// Life Recovery Residences (Made for More Houses)
export const IMPACT_SEED_HOUSES: RecoveryResidenceHouse[] =
  Array.isArray(pushForRecoveryJson.residences) && pushForRecoveryJson.residences.length > 0
    ? (pushForRecoveryJson.residences as any[]).map(normalizeHouse)
    : [
        {
          id: 'res_hope_main',
          name: 'Mens Made for More House',
          shortName: "Men's House",
          gender: 'mens',
          narrLevel: 'Level II',
          standard: 'NARR Std 8 & ORH',
          address: 'Chillicothe Community Corridor',
          city: 'Chillicothe',
          state: 'OH',
          capacityBeds: 6,
          currentResidents: 1,
          active: true,
          notes: 'Certified Level II monitored sober living with peer governance, random drug testing, and workforce coaching.',
        },
        {
          id: 'res_hope_womens',
          name: 'Womens Made for More House',
          shortName: "Women's House",
          gender: 'womens',
          narrLevel: 'Level II',
          standard: 'NARR Std 8 & ORH',
          address: 'Chillicothe Community Corridor',
          city: 'Chillicothe',
          state: 'OH',
          capacityBeds: 6,
          currentResidents: 0,
          active: true,
          notes: "Level II women's recovery living track under active community capital development and resident admissions intake.",
        },
      ];

// PUSH for Recovery Live Service Encounters (anonymized zero-PHI)
export const IMPACT_SEED_RESIDENT_SERVICES: ResidentServiceRecord[] = 
  Array.isArray(pushForRecoveryJson.services)
    ? (pushForRecoveryJson.services as any[]).map(normalizeService)
    : [];
