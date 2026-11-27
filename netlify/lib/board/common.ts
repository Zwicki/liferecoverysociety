import { DEFAULT_GOVERNANCE_SETTINGS } from '../../../src/shared/board/constants';
import type { BoardOrganization, GovernanceSettings } from '../../../src/shared/board/types';
import { boardDoc } from './firebaseAdmin';
import { notFound } from './http';

export async function getOrg(orgId: string): Promise<BoardOrganization> {
  const snap = await boardDoc('lrs_board_organizations', orgId).get();
  if (!snap.exists) throw notFound('This board organization has not been set up yet.');
  return snap.data() as BoardOrganization;
}

export function governanceOf(org: Pick<BoardOrganization, 'governance'> | null | undefined): GovernanceSettings {
  return { ...DEFAULT_GOVERNANCE_SETTINGS, ...(org?.governance || {}) } as GovernanceSettings;
}

export function defaultOrganization(orgId: string, name: string, legalName: string) {
  return {
    name,
    legalName,
    state: 'OH',
    tenantType: 'nonprofit' as const,
    timezone: 'America/New_York',
    governance: { ...DEFAULT_GOVERNANCE_SETTINGS },
    ai: {
      provider: 'gemini' as const,
      minutesModel: process.env.GEMINI_MODEL_MINUTES || 'gemini-2.5-pro',
      fastModel: process.env.GEMINI_MODEL_FAST || 'gemini-2.5-flash',
      enabled: true,
    },
    transcription: { provider: 'assemblyai' as const, enabled: true },
    sensitiveTermsDocId: orgId,
    legalHold: false,
    publicSlug: name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''),
  };
}

export const PART_SIZE = 400;

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}
