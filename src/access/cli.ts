// The developer's server command for owner access (MOQ-4 design D5, D9; runbook
// okf/runbooks/owner-access.md):
//   node src/access/cli.ts setup-link [--name "<display name>"]
//   node src/access/cli.ts reset --yes
// In the production stack: moq_compose exec app node src/access/cli.ts <command>.
// Its output goes to the developer's terminal, never to the service's log.
import { pathToFileURL } from 'node:url';
import { loadConfig, SettingError } from '../platform/config.ts';
import { createDatabase, type Db } from '../platform/db/client.ts';
import type { Clock } from './deps.ts';
import { resetAccess } from './reset.ts';
import { createSetupLink } from './setup-links.ts';

export const USAGE = [
  'Usage:',
  '  node src/access/cli.ts setup-link [--name "<display name>"]',
  '  node src/access/cli.ts reset --yes',
].join('\n');

const NAME_MAX = 100;

export interface CliIo {
  out(text: string): void;
  err(text: string): void;
}

export interface CliDeps {
  db: Db;
  publicUrl: string;
  now: Clock;
}

// The display name from `[--name <value>]`: undefined for the default, null when malformed.
function displayName(args: string[]): string | undefined | null {
  if (args.length === 0) return undefined;
  if (args.length !== 2 || args[0] !== '--name') return null;
  const name = args[1]!.trim();
  return name && name.length <= NAME_MAX ? name : null;
}

/**
 * Runs one command and returns its exit code: 0 done, 1 reset not confirmed, 2 usage error.
 * `setup-link` prints the link and its expiry; `reset` without `--yes` changes nothing.
 */
export async function runCli(args: string[], deps: CliDeps, io: CliIo): Promise<number> {
  const [command, ...rest] = args;
  if (command === 'setup-link') {
    const name = displayName(rest);
    if (name === null) {
      io.err(`--name needs a display name of 1 to ${NAME_MAX} characters.\n${USAGE}`);
      return 2;
    }
    const link = await createSetupLink(deps.db, {
      publicUrl: deps.publicUrl,
      now: deps.now(),
      displayName: name,
    });
    io.out(
      [
        `Setup link for the owner. It works once and expires at ${link.expiresAt.toISOString()}:`,
        link.url,
        'Send it to the owner through a private channel, then check that they used it.',
      ].join('\n'),
    );
    return 0;
  }
  if (command === 'reset') {
    if (rest.length !== 1 || rest[0] !== '--yes') {
      io.err(
        [
          'Reset access removes every passkey, ends every session and cancels every unused setup link.',
          'The owner then needs a new setup link to sign in.',
          'Nothing was changed. To reset, run: node src/access/cli.ts reset --yes',
        ].join('\n'),
      );
      return 1;
    }
    const removed = await resetAccess(deps.db, deps.now());
    io.out(
      `Access reset: removed ${removed.passkeys} passkey(s) and ${removed.sessions} session(s), cancelled ${removed.setupLinks} unused setup link(s).`,
    );
    return 0;
  }
  io.err(USAGE);
  return 2;
}

async function main(): Promise<number> {
  let config;
  try {
    config = loadConfig();
  } catch (error) {
    if (error instanceof SettingError) {
      console.error(error.message);
      return 1;
    }
    throw error;
  }
  const database = createDatabase(config.databaseUrl);
  try {
    return await runCli(
      process.argv.slice(2),
      { db: database.db, publicUrl: config.publicUrl, now: () => new Date() },
      { out: (text) => console.log(text), err: (text) => console.error(text) },
    );
  } finally {
    await database.pool.end();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().then(
    (code) => {
      process.exitCode = code;
    },
    (error: unknown) => {
      console.error('Failed:', error instanceof Error ? error.message : error);
      process.exitCode = 1;
    },
  );
}
