import type { AttendanceEntry, TranscriptSegment } from '../../../src/shared/board/types';
import type { AssemblyUtterance } from './assemblyai';
import { countProviderRedactions, redactText } from './redaction';
import type { SensitiveTermEntry } from '../../../src/shared/board/types';

/**
 * Converts AssemblyAI utterances into board transcript segments with stable ids, applying
 * deterministic redaction, and suggests speaker-label -> board member mappings.
 * (Adapted from Progress Path speakerClusterMapper.ts: counselor/client roles replaced by
 * board member names from meeting attendance. No localStorage learning.)
 */
export function utterancesToSegments(params: {
  utterances: AssemblyUtterance[];
  runIndex: number;
  runOffsetMs: number;
  terms: SensitiveTermEntry[];
  startSeq?: number;
}): TranscriptSegment[] {
  const { utterances, runIndex, runOffsetMs, terms } = params;
  let seq = params.startSeq ?? 0;
  return utterances
    .filter((u) => u.text && u.text.trim())
    .map((u) => {
      const provider = countProviderRedactions(u.text);
      const { text, redactions } = redactText(u.text.trim(), terms);
      const confidence = typeof u.confidence === 'number' ? Math.round(u.confidence * 1000) / 1000 : 0;
      return {
        id: `r${runIndex}-s${seq++}`,
        runIndex,
        speakerLabel: u.speaker || '?',
        startMs: runOffsetMs + (u.start || 0),
        endMs: runOffsetMs + (u.end || 0),
        text,
        confidence,
        lowConfidence: confidence < 0.6,
        redactions: [...provider, ...redactions],
      };
    });
}

function firstNameOf(name: string): string {
  return name.trim().split(/\s+/)[0]?.toLowerCase() || '';
}

/**
 * Suggest mappings using self-identification patterns common in roll calls and introductions:
 * "this is Jane", "Jane here", "Jane Doe, aye", "I'm Jane". Only suggests; the secretary confirms.
 */
export function suggestSpeakerMap(
  segments: TranscriptSegment[],
  attendance: Array<Pick<AttendanceEntry, 'uid' | 'name'>>
): Record<string, { uid?: string; name: string }> {
  const votes: Record<string, Record<string, number>> = {};
  for (const s of segments) {
    const key = `${s.runIndex}:${s.speakerLabel}`;
    const lower = s.text.toLowerCase();
    for (const a of attendance) {
      const first = firstNameOf(a.name);
      if (first.length < 2) continue;
      const full = a.name.toLowerCase();
      const patterns = [
        `this is ${first}`,
        `this is ${full}`,
        `${first} here`,
        `i'm ${first}`,
        `i am ${first}`,
        `my name is ${first}`,
        `${full}, aye`,
        `${full} aye`,
        `${first}, present`,
        `${first} present`,
      ];
      if (patterns.some((p) => lower.includes(p))) {
        votes[key] = votes[key] || {};
        votes[key][a.uid] = (votes[key][a.uid] || 0) + 1;
      }
    }
  }
  const out: Record<string, { uid?: string; name: string }> = {};
  for (const [key, counts] of Object.entries(votes)) {
    const best = Object.entries(counts).sort((a, b) => b[1] - a[1])[0];
    const person = attendance.find((a) => a.uid === best[0]);
    if (person) out[key] = { uid: person.uid, name: person.name };
  }
  return out;
}

export function applySpeakerMap(
  segments: TranscriptSegment[],
  map: Record<string, { uid?: string; name: string }>
): TranscriptSegment[] {
  return segments.map((s) => {
    const m = map[`${s.runIndex}:${s.speakerLabel}`];
    if (!m) return { ...s, speakerName: undefined, speakerUid: undefined };
    return { ...s, speakerName: m.name, ...(m.uid ? { speakerUid: m.uid } : { speakerUid: undefined }) };
  });
}
