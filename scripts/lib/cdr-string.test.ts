import { describe, expect, it } from 'vitest';
import { decodeCdrString, encodeCdrString } from './cdr-string.mjs';

const be = (text: string) => {
  const body = new TextEncoder().encode(text);
  const out = new Uint8Array(8 + body.length + 1);
  new DataView(out.buffer).setUint32(4, body.length + 1, false);
  out.set(body, 8);
  return out;
};

describe('decodeCdrString', () => {
  it('round-trips little endian strings, including UTF-8 and padding', () => {
    for (const s of ['', 'x', '{"t":1}', 'Dock door 3 — no-go', 'a'.repeat(5000)]) {
      expect(decodeCdrString(encodeCdrString(s))).toBe(s);
    }
  });
  it('reads big endian CDR too', () => {
    expect(decodeCdrString(be('{"kind":"estop"}'))).toBe('{"kind":"estop"}');
  });
  it('matches the bytes rosbag2 wrote for a real frame header', () => {
    // first 12 bytes of a /igor/ui/frame message in scripts/fixtures/tiny.mcap
    const head = [0x00, 0x01, 0x00, 0x00, 0x2a, 0x04, 0x00, 0x00];
    const body = new TextEncoder().encode('{"t":212200'.padEnd(0x42a - 1, ' '));
    const bytes = new Uint8Array([...head, ...body, 0]);
    expect(decodeCdrString(bytes).startsWith('{"t":212200')).toBe(true);
  });
  it('refuses what is not a plain CDR string', () => {
    const good = encodeCdrString('hello');
    expect(() => decodeCdrString(good.subarray(0, 6))).toThrow(/too short/);
    const xcdr2 = good.slice();
    xcdr2[1] = 0x07;
    expect(() => decodeCdrString(xcdr2)).toThrow(/encapsulation/);
    const long = good.slice();
    new DataView(long.buffer).setUint32(4, 999, true);
    expect(() => decodeCdrString(long)).toThrow(/runs past/);
    const noNul = good.slice();
    noNul[8 + 5] = 0x41;
    expect(() => decodeCdrString(noNul)).toThrow(/NUL/);
    const zero = good.slice();
    new DataView(zero.buffer).setUint32(4, 0, true);
    expect(() => decodeCdrString(zero)).toThrow(/trailing NUL/);
    const badUtf8 = encodeCdrString('ab');
    badUtf8[8] = 0xff;
    expect(() => decodeCdrString(badUtf8)).toThrow();
    expect(() => decodeCdrString('x' as unknown as Uint8Array)).toThrow(TypeError);
  });
});
