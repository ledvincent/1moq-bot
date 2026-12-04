import type { FastifyInstance } from 'fastify';
import { isUnsubscribePath, requestPath } from './public-paths.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Refuses every state-changing request whose `Origin` is not the tool's own, signed in or not,
 * with 403 (MOQ-4 design D8; spec user-access "Protected session"). A missing Origin is refused
 * too: browsers send it on every POST and fetch. It covers the public sign-in and setup steps
 * (login CSRF). `/u/*` is exempt: the one-click unsubscribe POST (RFC 8058) comes from mail
 * providers' servers without an Origin, and its token protects it.
 * Registered before the gate, so it runs before the session check.
 */
export function registerOriginCheck(app: FastifyInstance, publicUrl: string): void {
  const origin = new URL(publicUrl).origin;
  app.addHook('onRequest', async (request, reply) => {
    if (SAFE_METHODS.has(request.method) || isUnsubscribePath(requestPath(request))) return;
    if (request.headers.origin === origin) return;
    return reply.code(403).send({ error: 'cross-site request refused' });
  });
}
