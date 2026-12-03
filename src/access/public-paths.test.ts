import { describe, expect, it } from 'vitest';
import { isApiPath, isPublic, isUnsubscribePath } from './public-paths.ts';

describe('isPublic', () => {
  it.each([
    ['GET', '/health'],
    ['HEAD', '/health'],
    ['GET', '/sign-in'],
    ['GET', '/setup'],
    ['HEAD', '/setup'],
    ['GET', '/assets/index-abc123.js'],
    ['GET', '/assets/index-abc123.css'],
    ['GET', '/u/some-token'],
    ['POST', '/u/some-token'],
    ['GET', '/u'],
    ['POST', '/api/access/sign-in/options'],
    ['POST', '/api/access/sign-in/verify'],
    ['POST', '/api/access/setup/options'],
    ['POST', '/api/access/setup/verify'],
  ])('%s %s is public', (method, path) => {
    expect(isPublic(method, path)).toBe(true);
  });

  it.each([
    ['GET', '/'],
    ['GET', '/leads'],
    ['GET', '/settings'],
    ['GET', '/sign-in/'],
    ['GET', '/setup/x'],
    ['GET', '/healthz'],
    ['POST', '/health'],
    ['POST', '/sign-in'],
    ['GET', '/assets'],
    ['GET', '/uu/x'],
    ['GET', '/api/access/session'],
    ['POST', '/api/access/sign-out'],
    ['GET', '/api/access/sign-in/options'],
    ['POST', '/api/access/sign-in/options/x'],
    ['PUT', '/api/access/setup/verify'],
  ])('%s %s needs sign-in', (method, path) => {
    expect(isPublic(method, path)).toBe(false);
  });
});

describe('isApiPath and isUnsubscribePath', () => {
  it('match the prefix itself and what is below it, not a longer word', () => {
    expect([isApiPath('/api'), isApiPath('/api/x'), isApiPath('/apix'), isApiPath('/')]).toEqual([
      true,
      true,
      false,
      false,
    ]);
    expect([
      isUnsubscribePath('/u'),
      isUnsubscribePath('/u/x'),
      isUnsubscribePath('/unsubscribe'),
    ]).toEqual([true, true, false]);
  });
});
