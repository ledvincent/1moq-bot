import fastifyCookie from '@fastify/cookie';
import type { FastifyInstance } from 'fastify';
import type { AccessOptions } from './deps.ts';
import { registerGate } from './gate.ts';
import { registerOriginCheck } from './origin-check.ts';
import { registerSessionRoutes } from './session-routes.ts';
import { registerSetup } from './setup.ts';
import { registerSignIn } from './sign-in.ts';

export type { AccessOptions, Clock } from './deps.ts';

/**
 * Puts the owner's sign-in in front of the whole app (MOQ-4 design D8): the cross-site check,
 * then the gate, as root-level hooks that cover every route and the not-found handler, plus the
 * sign-in, setup, session and sign-out routes. Call it on the root instance before any other
 * route or plugin.
 */
export async function registerAccess(app: FastifyInstance, options: AccessOptions): Promise<void> {
  await app.register(fastifyCookie);
  // Order matters: the cross-site check runs before the session check.
  registerOriginCheck(app, options.publicUrl);
  registerGate(app, options);
  registerSignIn(app, options);
  registerSetup(app, options);
  registerSessionRoutes(app, options);
}
