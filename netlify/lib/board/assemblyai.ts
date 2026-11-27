/**
 * AssemblyAI client for board meetings. Adapted from Progress Path's
 * src/app/api/transcribe/assemblyai/route.ts (universal-3-pro -> universal-2 fallback, speaker labels),
 * with these deliberate differences:
 *  - API key comes ONLY from the server env (never from the browser)
 *  - AssemblyAI fetches audio directly from a short-lived signed GCS URL (no chunk relay via Netlify Blobs)
 *  - Governance vocabulary instead of clinical vocabulary
 *  - PII redaction enabled at the provider (person names intentionally NOT redacted so directors stay identifiable)
 *  - Results delivered by webhook; transcripts deleted at AssemblyAI after we store the redacted text
 */

const BASE = 'https://api.assemblyai.com/v2';

export const GOVERNANCE_VOCAB = [
  'motion', 'second', 'seconded', 'quorum', 'aye', 'nay', 'abstain', 'recuse', 'recusal', 'adjourn',
  'executive session', 'minutes', 'bylaws', 'treasurer', 'chair', 'secretary', 'consent agenda',
  'Life Recovery Society', 'Made for More', 'Hope Dealers', 'Chillicothe', 'Ross County', 'ADAMH', 'NARR',
];

export const REDACT_PII_POLICIES = [
  'medical_condition',
  'medical_process',
  'drug',
  'injury',
  'blood_type',
  'date_of_birth',
  'phone_number',
  'email_address',
  'us_social_security_number',
  'banking_information',
  'credit_card_number',
  'drivers_license',
  'location_address',
];

function apiKey(): string {
  const k = (process.env.ASSEMBLYAI_API_KEY || '').trim();
  if (!k) throw new Error('ASSEMBLYAI_NOT_CONFIGURED');
  return k;
}

export function assemblyConfigured(): boolean {
  return Boolean((process.env.ASSEMBLYAI_API_KEY || '').trim() && (process.env.ASSEMBLYAI_WEBHOOK_SECRET || '').trim());
}

export interface AssemblyUtterance {
  speaker: string;
  start: number;
  end: number;
  text: string;
  confidence: number;
}

export interface AssemblyTranscript {
  id: string;
  status: 'queued' | 'processing' | 'completed' | 'error';
  error?: string;
  utterances?: AssemblyUtterance[] | null;
  speech_model?: string;
}

export async function submitTranscript(params: { audioUrl: string; webhookUrl: string }): Promise<{ id: string; speechModel: string }> {
  const base = {
    audio_url: params.audioUrl,
    speaker_labels: true,
    punctuate: true,
    format_text: true,
    word_boost: GOVERNANCE_VOCAB,
    boost_param: 'default',
    redact_pii: true,
    redact_pii_policies: REDACT_PII_POLICIES,
    redact_pii_sub: 'entity_name',
    webhook_url: params.webhookUrl,
    webhook_auth_header_name: 'X-Board-Webhook-Secret',
    webhook_auth_header_value: (process.env.ASSEMBLYAI_WEBHOOK_SECRET || '').trim(),
  };
  const attempt = async (models: string[]) =>
    fetch(`${BASE}/transcript`, {
      method: 'POST',
      headers: { authorization: apiKey(), 'content-type': 'application/json' },
      body: JSON.stringify({ ...base, speech_models: models }),
    });

  let speechModel = 'universal-3-pro';
  let res = await attempt(['universal-3-pro']);
  if (!res.ok) {
    speechModel = 'universal-2';
    res = await attempt(['universal-2']);
  }
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`AssemblyAI rejected the request (${res.status}): ${text.slice(0, 300)}`);
  }
  const data = (await res.json()) as { id: string };
  return { id: data.id, speechModel };
}

export async function getTranscript(id: string): Promise<AssemblyTranscript> {
  const res = await fetch(`${BASE}/transcript/${encodeURIComponent(id)}`, { headers: { authorization: apiKey() } });
  if (!res.ok) throw new Error(`AssemblyAI fetch failed (${res.status})`);
  return (await res.json()) as AssemblyTranscript;
}

/** Remove the transcript (and its redacted text) from AssemblyAI after we have stored it. */
export async function deleteTranscript(id: string): Promise<boolean> {
  try {
    const res = await fetch(`${BASE}/transcript/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { authorization: apiKey() } });
    return res.ok;
  } catch {
    return false;
  }
}
