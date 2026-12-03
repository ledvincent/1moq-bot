// Settings read from the environment and checked at start.
// Error messages name the setting, never its value.

export interface Config {
  databaseUrl: string;
  port: number;
  host: string;
  webDir: string;
  // On unless DRY_RUN is exactly `false`: the send gate then sends to the internal test address.
  dryRun: boolean;
  // The tool's own address (an origin, no trailing slash): the passkey relying party and the only
  // origin allowed to send state-changing requests (MOQ-4 design D3).
  publicUrl: string;
  // Days a session lasts without use (MOQ-4 design D6).
  sessionDays: number;
}

export class SettingError extends Error {
  readonly setting: string;

  constructor(setting: string, message: string) {
    super(message);
    this.name = 'SettingError';
    this.setting = setting;
  }
}

export class MissingSettingError extends SettingError {
  constructor(setting: string) {
    super(setting, `Missing required setting: ${setting}`);
    this.name = 'MissingSettingError';
  }
}

type Env = Record<string, string | undefined>;

function required(env: Env, name: string): string {
  const value = env[name]?.trim();
  if (!value) throw new MissingSettingError(name);
  return value;
}

function optional(env: Env, name: string, fallback: string): string {
  const value = env[name]?.trim();
  return value ? value : fallback;
}

function port(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < 0 || value > 65535) {
    throw new SettingError(name, `Invalid setting: ${name} must be a port number`);
  }
  return value;
}

// Fails closed: unset or blank is on, only exactly `true` or `false` is accepted.
function dryRun(env: Env, name: string): boolean {
  const raw = env[name]?.trim();
  if (!raw || raw === 'true') return true;
  if (raw === 'false') return false;
  throw new SettingError(name, `Invalid setting: ${name} must be true or false`);
}

// https://<host>, or http://localhost[:port] (a secure context for WebAuthn), with no path.
function publicUrl(env: Env, name: string, fallback: string): string {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const invalid = () =>
    new SettingError(
      name,
      `Invalid setting: ${name} must be https://<host> or http://localhost[:port], with no path`,
    );
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw invalid();
  }
  const secure =
    url.protocol === 'https:' || (url.protocol === 'http:' && url.hostname === 'localhost');
  const bare = url.pathname === '/' && !url.search && !url.hash && !url.username && !url.password;
  // The parsed URL drops an empty `?` or `#`: the raw text must also be scheme, host and at most `/`.
  if (!secure || !bare || !/^https?:\/\/[^/?#]+\/?$/.test(raw)) throw invalid();
  return url.origin;
}

function sessionDays(env: Env, name: string, fallback: number): number {
  const raw = env[name]?.trim();
  if (!raw) return fallback;
  const value = /^\d+$/.test(raw) ? Number(raw) : NaN;
  if (!(value >= 1 && value <= 365)) {
    throw new SettingError(
      name,
      `Invalid setting: ${name} must be a whole number of days from 1 to 365`,
    );
  }
  return value;
}

export function loadConfig(env: Env = process.env): Config {
  const listenPort = port(env, 'PORT', 3000);
  return {
    databaseUrl: required(env, 'DATABASE_URL'),
    port: listenPort,
    host: optional(env, 'HOST', '127.0.0.1'),
    webDir: optional(env, 'WEB_DIR', 'dist/web'),
    dryRun: dryRun(env, 'DRY_RUN'),
    publicUrl: publicUrl(env, 'PUBLIC_URL', `http://localhost:${listenPort}`),
    sessionDays: sessionDays(env, 'SESSION_DAYS', 30),
  };
}
