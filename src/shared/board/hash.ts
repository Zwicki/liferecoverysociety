/**
 * Cross-runtime (browser + Node 18+) SHA-256 and canonical JSON serialization.
 */

export async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function normalizeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') {
    return value;
  }
  if (value instanceof Date) return value.toISOString();
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    // Firestore Timestamp (client or admin): serialize deterministically
    if (typeof rec.seconds === 'number' && typeof rec.nanoseconds === 'number') {
      return { nanoseconds: rec.nanoseconds, seconds: rec.seconds };
    }
    if (typeof rec._seconds === 'number' && typeof rec._nanoseconds === 'number') {
      return { nanoseconds: rec._nanoseconds, seconds: rec._seconds };
    }
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(rec).sort()) {
      const v = rec[key];
      if (v !== undefined && typeof v !== 'function') sorted[key] = normalizeValue(v);
    }
    return sorted;
  }
  return String(value);
}

/** JSON with recursively sorted keys; undefined dropped; timestamps normalized. */
export function canonicalJson(obj: unknown): string {
  return JSON.stringify(normalizeValue(obj));
}

export async function sha256Json(obj: unknown): Promise<string> {
  return sha256Hex(canonicalJson(obj));
}
