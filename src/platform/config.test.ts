import { describe, expect, it } from 'vitest';
import { loadConfig, MissingSettingError, SettingError } from './config.ts';

describe('config', () => {
  it('Missing required setting: names DATABASE_URL and refuses to load', () => {
    const load = () => loadConfig({ PORT: '3000' });
    expect(load).toThrow(MissingSettingError);
    expect(load).toThrow('Missing required setting: DATABASE_URL');
  });

  it('Missing required setting: a blank value counts as missing', () => {
    expect(() => loadConfig({ DATABASE_URL: '   ' })).toThrow(
      'Missing required setting: DATABASE_URL',
    );
  });

  it('never prints a setting value in its errors', () => {
    const secret = 'not-a-port-s3cret';
    try {
      loadConfig({ DATABASE_URL: 'postgres://u:p@h/db', PORT: secret });
      expect.fail('expected an error');
    } catch (error) {
      expect((error as Error).message).toContain('PORT');
      expect((error as Error).message).not.toContain(secret);
    }
  });

  it('applies the defaults for optional settings', () => {
    expect(loadConfig({ DATABASE_URL: 'postgres://u:p@h/db' })).toEqual({
      databaseUrl: 'postgres://u:p@h/db',
      port: 3000,
      host: '127.0.0.1',
      webDir: 'dist/web',
      dryRun: true,
      publicUrl: 'http://localhost:3000',
      sessionDays: 30,
    });
  });

  describe('PUBLIC_URL', () => {
    const base = { DATABASE_URL: 'postgres://u:p@h/db' };

    it('defaults to localhost on the listening port', () => {
      expect(loadConfig({ ...base, PORT: '4100' }).publicUrl).toBe('http://localhost:4100');
    });

    it.each([
      ['https://app.1moq.example', 'https://app.1moq.example'],
      ['https://app.1moq.example/', 'https://app.1moq.example'],
      ['https://localhost', 'https://localhost'],
      ['https://app.1moq.example:8443', 'https://app.1moq.example:8443'],
      ['http://localhost', 'http://localhost'],
      ['http://localhost:3000', 'http://localhost:3000'],
    ])('accepts %s as the origin %s', (value, origin) => {
      expect(loadConfig({ ...base, PUBLIC_URL: value }).publicUrl).toBe(origin);
    });

    it.each([
      'http://app.1moq.example',
      'http://127.0.0.1:3000',
      'https://app.1moq.example/tool',
      'https://app.1moq.example?x=1',
      'https://app.1moq.example#x',
      'https://user:pw@app.1moq.example',
      'ftp://localhost',
      'app.1moq.example',
      'not a url s3cret',
    ])('refuses %s, naming PUBLIC_URL without the value', (value) => {
      try {
        loadConfig({ ...base, PUBLIC_URL: value });
        expect.fail('expected an error');
      } catch (error) {
        expect(error).toBeInstanceOf(SettingError);
        expect((error as SettingError).setting).toBe('PUBLIC_URL');
        expect((error as Error).message).toBe(
          'Invalid setting: PUBLIC_URL must be https://<host> or http://localhost[:port], with no path',
        );
      }
    });
  });

  describe('SESSION_DAYS', () => {
    const base = { DATABASE_URL: 'postgres://u:p@h/db' };

    it('Session length from the setting: SESSION_DAYS=7 gives 7-day sessions', () => {
      expect(loadConfig({ ...base, SESSION_DAYS: '7' }).sessionDays).toBe(7);
    });

    it('accepts the limits 1 and 365, and a blank value means 30', () => {
      expect(loadConfig({ ...base, SESSION_DAYS: '1' }).sessionDays).toBe(1);
      expect(loadConfig({ ...base, SESSION_DAYS: '365' }).sessionDays).toBe(365);
      expect(loadConfig({ ...base, SESSION_DAYS: '  ' }).sessionDays).toBe(30);
    });

    it.each(['0', '366', '-1', '7.5', '1e2', 'thirty', '30d'])(
      'Session length from the setting: an invalid value (%s) names SESSION_DAYS without the value',
      (value) => {
        try {
          loadConfig({ ...base, SESSION_DAYS: value });
          expect.fail('expected an error');
        } catch (error) {
          expect(error).toBeInstanceOf(SettingError);
          expect((error as SettingError).setting).toBe('SESSION_DAYS');
          expect((error as Error).message).toBe(
            'Invalid setting: SESSION_DAYS must be a whole number of days from 1 to 365',
          );
        }
      },
    );
  });

  describe('DRY_RUN', () => {
    const base = { DATABASE_URL: 'postgres://u:p@h/db' };

    it('Dry-run on when unset: dryRun is true without DRY_RUN or with it blank', () => {
      expect(loadConfig(base).dryRun).toBe(true);
      expect(loadConfig({ ...base, DRY_RUN: '' }).dryRun).toBe(true);
      expect(loadConfig({ ...base, DRY_RUN: '   ' }).dryRun).toBe(true);
      expect(loadConfig({ ...base, DRY_RUN: 'true' }).dryRun).toBe(true);
    });

    it('Dry-run off when set off: dryRun is false only for exactly false', () => {
      expect(loadConfig({ ...base, DRY_RUN: 'false' }).dryRun).toBe(false);
    });

    it.each(['0', 'no', 'FALSE', 'off', 'True', 'yes-s3cret'])(
      'Invalid dry-run value refuses to start: %s names DRY_RUN without the value',
      (value) => {
        try {
          loadConfig({ ...base, DRY_RUN: value });
          expect.fail('expected an error');
        } catch (error) {
          expect(error).toBeInstanceOf(SettingError);
          expect((error as SettingError).setting).toBe('DRY_RUN');
          expect((error as Error).message).toBe('Invalid setting: DRY_RUN must be true or false');
          expect((error as Error).message).not.toContain(value);
        }
      },
    );
  });
});
