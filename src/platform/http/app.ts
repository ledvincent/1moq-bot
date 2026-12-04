import path from 'node:path';
import Fastify, { type FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import { registerAccess, type Clock } from '../../access/index.ts';
import * as schema from '../db/schema.ts';
import { registerHealth } from './health.ts';

export interface AppOptions {
  pool: pg.Pool;
  webDir: string;
  logger?: boolean;
  // The tool's own origin (config PUBLIC_URL): the passkeys' relying party and the only origin
  // allowed to change anything.
  publicUrl: string;
  // Days a session lasts without use (config SESSION_DAYS).
  sessionDays: number;
  // The current time; the tests move it.
  now?: Clock;
}

export function isPageAddress(url: string): boolean {
  const pathname = url.split('?')[0] ?? '';
  return !['/api', '/u'].some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

/**
 * Builds the web app: the owner's sign-in gate in front of everything (MOQ-4), the health check,
 * the API and the built UI.
 */
export async function buildApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? true });
  // First, so its hooks cover every route registered after it and the not-found handler.
  await registerAccess(app, {
    db: drizzle(options.pool, { schema }),
    publicUrl: options.publicUrl,
    sessionDays: options.sessionDays,
    now: options.now ?? (() => new Date()),
  });
  registerHealth(app, options.pool);
  await app.register(fastifyStatic, { root: path.resolve(options.webDir), prefix: '/' });
  // Page addresses answer the app, which picks the page; /api and /u keep a plain 404.
  app.setNotFoundHandler((request, reply) => {
    if ((request.method === 'GET' || request.method === 'HEAD') && isPageAddress(request.url)) {
      return reply.type('text/html').sendFile('index.html');
    }
    return reply.code(404).send({
      message: `Route ${request.method}:${request.url} not found`,
      error: 'Not Found',
      statusCode: 404,
    });
  });
  return app;
}
