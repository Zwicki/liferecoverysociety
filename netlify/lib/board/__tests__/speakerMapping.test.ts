import { describe, expect, it } from 'vitest';
import { applySpeakerMap, suggestSpeakerMap, utterancesToSegments } from '../speakerMapping';

const utterances = [
  { speaker: 'A', start: 0, end: 4000, text: 'Good evening, this is Jane, I call the meeting to order.', confidence: 0.95 },
  { speaker: 'B', start: 4000, end: 6000, text: 'Robert here. Present.', confidence: 0.92 },
  { speaker: 'B', start: 6000, end: 9000, text: 'I move we approve the budget. Call Marcus at 614-555-1212.', confidence: 0.4 },
];
const attendance = [
  { uid: 'u-jane', name: 'Jane Doe' },
  { uid: 'u-rob', name: 'Robert Smith' },
];

describe('utterancesToSegments', () => {
  it('builds stable ids, applies offsets, flags low confidence, and redacts', () => {
    const segs = utterancesToSegments({
      utterances,
      runIndex: 1,
      runOffsetMs: 60000,
      terms: [{ term: 'Marcus', replacement: '[RESIDENT]', caseSensitive: false }],
    });
    expect(segs.map((s) => s.id)).toEqual(['r1-s0', 'r1-s1', 'r1-s2']);
    expect(segs[0].startMs).toBe(60000);
    expect(segs[2].lowConfidence).toBe(true);
    expect(segs[2].text).toContain('[RESIDENT]');
    expect(segs[2].text).toContain('[REDACTED-PHONE]');
    expect(segs[2].text).not.toContain('Marcus');
  });
});

describe('suggestSpeakerMap', () => {
  it('maps self-identified speakers to members', () => {
    const segs = utterancesToSegments({ utterances, runIndex: 0, runOffsetMs: 0, terms: [] });
    const map = suggestSpeakerMap(segs, attendance);
    expect(map['0:A']).toEqual({ uid: 'u-jane', name: 'Jane Doe' });
    expect(map['0:B']).toEqual({ uid: 'u-rob', name: 'Robert Smith' });
    const applied = applySpeakerMap(segs, map);
    expect(applied[2].speakerName).toBe('Robert Smith');
  });
});
