import type { SegmentRedaction, SensitiveTermEntry } from '../../../src/shared/board/types';

/**
 * Deterministic redaction (no AI). Runs on AssemblyAI's already-PII-redacted text as a second layer,
 * again before any Gemini call, and before publishing. Redaction records NEVER contain the original text.
 */

interface PatternRule {
  category: string;
  regex: RegExp;
}

const PATTERNS: PatternRule[] = [
  { category: 'EMAIL', regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { category: 'SSN', regex: /\b\d{3}-\d{2}-\d{4}\b/g },
  { category: 'PHONE', regex: /(?:\+?1[\s.-]?)?\(?\b\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g },
  {
    category: 'ADDRESS',
    regex: /\b\d{1,6}\s+(?:[A-Z][a-z]+\s){0,3}(?:St|Street|Ave|Avenue|Rd|Road|Dr|Drive|Ln|Lane|Ct|Court|Blvd|Boulevard|Way|Pl|Place|Pike|Hwy|Highway)\b\.?/g,
  },
  { category: 'DATE_OF_BIRTH', regex: /\b(?:DOB|D\.O\.B\.|date of birth|born on)\s*:?\s*[A-Za-z0-9,\/\-\s]{4,20}\b/gi },
  { category: 'CASE_NUMBER', regex: /\b(?:case|docket)\s*(?:no\.?|number|#)\s*[A-Z0-9\-]{3,}\b/gi },
];

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export interface RedactionResult {
  text: string;
  redactions: SegmentRedaction[];
}

export function redactText(input: string, terms: SensitiveTermEntry[] = []): RedactionResult {
  let text = input;
  const redactions: SegmentRedaction[] = [];

  // Longest terms first so "Mary Ann" wins over "Mary"
  const sortedTerms = [...terms].filter((t) => t.term.trim()).sort((a, b) => b.term.length - a.term.length);
  for (const t of sortedTerms) {
    const re = new RegExp(`(?<![A-Za-z0-9])${escapeRegex(t.term.trim())}(?![A-Za-z0-9])`, t.caseSensitive ? 'g' : 'gi');
    text = text.replace(re, () => {
      redactions.push({ category: 'SENSITIVE_TERM', method: 'sensitive_term' });
      return t.replacement || '[REDACTED-NAME]';
    });
  }

  for (const p of PATTERNS) {
    text = text.replace(p.regex, () => {
      redactions.push({ category: p.category, method: 'pattern' });
      return `[REDACTED-${p.category}]`;
    });
  }

  return { text, redactions };
}

/** Count AssemblyAI entity placeholders like [PHONE_NUMBER] / [MEDICAL_CONDITION]. */
export function countProviderRedactions(text: string): SegmentRedaction[] {
  const matches = text.match(/\[[A-Z_]{3,}\]/g) || [];
  return matches
    .filter((m) => !m.startsWith('[REDACTED-'))
    .map((m) => ({ category: m.slice(1, -1), method: 'assemblyai' as const }));
}

/** True if text still contains any redaction marker (used to block publishing raw markers publicly). */
export function containsRedactionMarker(text: string): boolean {
  return /\[REDACTED-[A-Z_]+\]|\[(?:RESIDENT|MEDICAL_CONDITION|MEDICAL_PROCESS|DRUG|INJURY|PERSON_NAME|PHONE_NUMBER|EMAIL_ADDRESS|LOCATION_ADDRESS|DATE_OF_BIRTH)\]/.test(text);
}
