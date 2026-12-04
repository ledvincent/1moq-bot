import { describe, expect, it } from 'vitest';
import { hashSecret, looksLikeSecret, newSecret } from './secrets.ts';

describe('newSecret', () => {
  it('is 32 bytes as base64url: 43 URL-safe characters, no padding', () => {
    const secret = newSecret();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(secret, 'base64url')).toHaveLength(32);
  });

  it('differs on every call', () => {
    const secrets = new Set(Array.from({ length: 50 }, () => newSecret()));
    expect(secrets.size).toBe(50);
  });
});

describe('hashSecret', () => {
  it('is the SHA-256 hex of the secret, stable across calls', () => {
    // SHA-256 of "abc", from FIPS 180-2.
    expect(hashSecret('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(hashSecret('abc')).toBe(hashSecret('abc'));
  });

  it('never contains the secret', () => {
    const secret = newSecret();
    expect(hashSecret(secret)).not.toContain(secret);
    expect(hashSecret(secret)).toMatch(/^[0-9a-f]{64}$/);
  });
});

describe('looksLikeSecret', () => {
  it('accepts a secret from newSecret', () => {
    expect(looksLikeSecret(newSecret())).toBe(true);
  });

  it.each([
    ['missing', undefined],
    ['not a string', 42],
    ['empty', ''],
    ['too short', 'a'.repeat(42)],
    ['too long', 'a'.repeat(44)],
    ['outside the alphabet', `${'a'.repeat(42)}+`],
  ])('refuses a value that is %s', (_, value) => {
    expect(looksLikeSecret(value)).toBe(false);
  });
});
