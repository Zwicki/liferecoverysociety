import { describe, expect, it } from 'vitest';
import { canonicalJson, sha256Hex, sha256Json } from '../hash';

describe('hash', () => {
  it('sha256Hex matches a known vector', async () => {
    expect(await sha256Hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });
  it('canonicalJson sorts keys recursively and drops undefined', () => {
    expect(canonicalJson({ b: 1, a: { d: 2, c: undefined, b: [3, { z: 1, y: 2 }] } })).toBe(
      '{"a":{"b":[3,{"y":2,"z":1}],"d":2},"b":1}'
    );
  });
  it('sha256Json is key-order independent', async () => {
    expect(await sha256Json({ a: 1, b: 2 })).toBe(await sha256Json({ b: 2, a: 1 }));
  });
  it('normalizes timestamp-like objects', () => {
    expect(canonicalJson({ t: { _seconds: 5, _nanoseconds: 7 } })).toBe('{"t":{"nanoseconds":7,"seconds":5}}');
  });
});
