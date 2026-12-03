import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  accessRows,
  createTestbed,
  enrolled,
  PUBLIC_URL,
  type Testbed,
} from '../../tests/helpers/access-testbed.ts';
import { SoftAuthenticator } from '../../tests/helpers/soft-authenticator.ts';
import { runCli } from './cli.ts';

const cliFile = fileURLToPath(new URL('./cli.ts', import.meta.url));

let testbed: Testbed;

beforeEach(async () => {
  testbed = await createTestbed();
});

afterEach(async () => {
  await testbed.close();
});

async function cli(...args: string[]) {
  const out: string[] = [];
  const err: string[] = [];
  const code = await runCli(
    args,
    { db: testbed.database.db, publicUrl: PUBLIC_URL, now: testbed.now },
    { out: (text) => out.push(text), err: (text) => err.push(text) },
  );
  return { code, out: out.join('\n'), err: err.join('\n') };
}

const LINK = /http:\/\/localhost:3000\/setup#([A-Za-z0-9_-]{43})/;

describe('setup-link', () => {
  it('prints <PUBLIC_URL>/setup#<secret> and its expiry; the database holds only its hash', async () => {
    const run = await cli('setup-link');
    expect(run.code).toBe(0);
    const secret = LINK.exec(run.out)?.[1];
    expect(secret).toBeDefined();
    expect(run.out).toContain('2026-11-03T09:00:00.000Z');
    expect(run.err).toBe('');

    const rows = await testbed.database.pool.query<{ id: string }>('select id from setup_link');
    expect(rows.rows).toEqual([{ id: createHash('sha256').update(secret!).digest('hex') }]);
  });

  it('creates the account once, named by --name, and "Owner" by default', async () => {
    expect((await cli('setup-link', '--name', '  Ana  ')).code).toBe(0);
    expect((await cli('setup-link', '--name', 'Someone else')).code).toBe(0);
    const users = await testbed.database.pool.query('select display_name from app_user');
    expect(users.rows).toEqual([{ display_name: 'Ana' }]);
  });

  it.each([[['--name']], [['--name', '   ']], [['--name', 'x'.repeat(101)]], [['--nmae', 'Ana']]])(
    'refuses a malformed name (%j) with exit 2 and creates nothing',
    async (args) => {
      const run = await cli('setup-link', ...args);
      expect(run.code).toBe(2);
      expect(run.out).toBe('');
      expect(await accessRows(testbed)).toMatchObject({ app_user: 0, setup_link: 0 });
    },
  );
});

describe('reset', () => {
  it.each([[[]], [['yes']], [['--yes', 'now']]])(
    'without exactly --yes (%j) changes nothing and exits 1',
    async (args) => {
      await enrolled(testbed, new SoftAuthenticator());
      const before = await accessRows(testbed);
      const run = await cli('reset', ...args);
      expect(run.code).toBe(1);
      expect(run.err).toContain('Nothing was changed');
      expect(await accessRows(testbed)).toEqual(before);
    },
  );

  it('with --yes removes the passkeys and sessions and says how many', async () => {
    await enrolled(testbed, new SoftAuthenticator());
    const run = await cli('reset', '--yes');
    expect(run.code).toBe(0);
    expect(run.out).toBe(
      'Access reset: removed 1 passkey(s) and 1 session(s), cancelled 0 unused setup link(s).',
    );
    expect(await accessRows(testbed)).toMatchObject({ passkey_credential: 0, user_session: 0 });
  });
});

describe('usage', () => {
  it.each([[[]], [['sign-up']]])(
    'an unknown command (%j) prints the usage and exits 2',
    async (args) => {
      const run = await cli(...args);
      expect(run.code).toBe(2);
      expect(run.err).toContain('Usage:');
    },
  );
});

describe('the command as run on the server', () => {
  it('prints the link on stdout and no secret on stderr', () => {
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: testbed.database.pool.options.connectionString,
      PUBLIC_URL: 'https://app.1moq.example',
    };
    const result = spawnSync(process.execPath, [cliFile, 'setup-link'], {
      env,
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(result.status).toBe(0);
    const secret = /https:\/\/app\.1moq\.example\/setup#([A-Za-z0-9_-]{43})/.exec(
      result.stdout,
    )?.[1];
    expect(secret).toBeDefined();
    expect(result.stderr).not.toContain(secret);
  });

  it('a missing setting stops it, naming the setting', () => {
    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.DATABASE_URL;
    const result = spawnSync(process.execPath, [cliFile, 'setup-link'], {
      env,
      encoding: 'utf8',
      timeout: 30_000,
    });
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Missing required setting: DATABASE_URL');
    expect(result.stdout).toBe('');
  });
});
