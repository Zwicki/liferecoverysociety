import { describe, expect, it } from 'vitest';
import { containsRedactionMarker, countProviderRedactions, redactText } from '../redaction';

describe('redactText', () => {
  it('redacts phone numbers in common formats', () => {
    for (const p of ['614-200-2139', '(614) 200-2139', '614.200.2139', '+1 614 200 2139']) {
      const r = redactText(`Call me at ${p} tomorrow`);
      expect(r.text).toContain('[REDACTED-PHONE]');
      expect(r.text).not.toContain('2139');
    }
  });
  it('redacts emails, SSNs, and street addresses', () => {
    const r = redactText('Email jane@example.com, SSN 123-45-6789, lives at 190 Caldwell Street.');
    expect(r.text).toBe('Email [REDACTED-EMAIL], SSN [REDACTED-SSN], lives at [REDACTED-ADDRESS]');
  });
  it('redacts DOB phrases', () => {
    expect(redactText('DOB: 04/12/1988 was noted').text).toContain('[REDACTED-DATE_OF_BIRTH]');
  });
  it('redacts sensitive terms whole-word and case-insensitively, longest first', () => {
    const r = redactText('Marcus and marcus spoke; Mary Ann too. Marcusville is a place.', [
      { term: 'Marcus', replacement: '[RESIDENT]', caseSensitive: false },
      { term: 'Mary Ann', replacement: '[RESIDENT]', caseSensitive: false },
      { term: 'Mary', replacement: '[RESIDENT]', caseSensitive: false },
    ]);
    expect(r.text).toBe('[RESIDENT] and [RESIDENT] spoke; [RESIDENT] too. Marcusville is a place.');
  });
  it('redaction records never include the original text', () => {
    const r = redactText('Marcus at 614-200-2139', [{ term: 'Marcus', replacement: '[RESIDENT]', caseSensitive: false }]);
    expect(JSON.stringify(r.redactions)).not.toMatch(/Marcus|614/);
    expect(r.redactions.map((x) => x.category).sort()).toEqual(['PHONE', 'SENSITIVE_TERM']);
  });
  it('leaves ordinary governance text alone', () => {
    const t = 'Motion by Jane Doe, seconded by John Smith, passed 5-0 with a quorum of 4.';
    expect(redactText(t).text).toBe(t);
  });
});

describe('provider markers', () => {
  it('counts AssemblyAI entity placeholders', () => {
    expect(countProviderRedactions('He has [MEDICAL_CONDITION] and [DRUG] issues').map((r) => r.category)).toEqual(['MEDICAL_CONDITION', 'DRUG']);
  });
  it('detects remaining markers', () => {
    expect(containsRedactionMarker('Clean text')).toBe(false);
    expect(containsRedactionMarker('A [REDACTED-PHONE] here')).toBe(true);
    expect(containsRedactionMarker('A [MEDICAL_CONDITION] here')).toBe(true);
  });
});
