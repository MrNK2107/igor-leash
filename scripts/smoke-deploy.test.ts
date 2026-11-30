import { describe, expect, it } from 'vitest';
// @ts-expect-error plain .mjs without type declarations
import * as smoke from './smoke-deploy.mjs';

const { joinUrl, parseHttpUrl } = smoke as {
  joinUrl: (b: string, p: string) => string;
  parseHttpUrl: (v: string | undefined) => string | undefined;
};

describe('smoke-deploy helpers', () => {
  it('joins with exactly one slash and keeps a sub-path', () => {
    expect(joinUrl('https://a.dev/', '/igor/')).toBe('https://a.dev/igor/');
    expect(joinUrl('https://a.dev/repo', 'health')).toBe('https://a.dev/repo/health');
  });
  it('accepts only http(s) URLs', () => {
    expect(parseHttpUrl('https://a.dev')).toBe('https://a.dev/');
    expect(parseHttpUrl('javascript:alert(1)')).toBeUndefined();
    expect(parseHttpUrl('nope')).toBeUndefined();
    expect(parseHttpUrl(undefined)).toBeUndefined();
  });
});
