import { describe, expect, it } from 'vitest';
import { challengeOf } from './challenges.ts';
import { relyingParty } from './deps.ts';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString('base64url');

describe('challengeOf', () => {
  it("reads the challenge from the response's clientDataJSON", () => {
    const response = {
      id: 'abc',
      response: { clientDataJSON: encode({ type: 'webauthn.get', challenge: 'Y2hhbGxlbmdl' }) },
    };
    expect(challengeOf(response)).toBe('Y2hhbGxlbmdl');
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a string', 'x'],
    ['no inner response', {}],
    ['no clientDataJSON', { response: {} }],
    ['clientDataJSON not a string', { response: { clientDataJSON: 42 } }],
    ['clientDataJSON not JSON', { response: { clientDataJSON: 'bm90IGpzb24' } }],
    ['JSON null', { response: { clientDataJSON: encode(null) } }],
    ['no challenge', { response: { clientDataJSON: encode({ type: 'webauthn.get' }) } }],
    ['an empty challenge', { response: { clientDataJSON: encode({ challenge: '' }) } }],
    [
      'a challenge that is not a string',
      { response: { clientDataJSON: encode({ challenge: 1 }) } },
    ],
  ])('gives null for %s', (_, response) => {
    expect(challengeOf(response)).toBeNull();
  });
});

describe('relyingParty', () => {
  it('is the host of the public address, with its origin', () => {
    expect(relyingParty('https://app.1moq.example')).toEqual({
      id: 'app.1moq.example',
      origin: 'https://app.1moq.example',
      name: '1moq-bot',
    });
    expect(relyingParty('http://localhost:3000')).toMatchObject({
      id: 'localhost',
      origin: 'http://localhost:3000',
    });
  });
});
