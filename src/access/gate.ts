import type { FastifyInstance } from 'fastify';
import type { AccessOptions } from './deps.ts';
import { isApiPath, isPublic, requestPath } from './public-paths.ts';
import { findSession, SESSION_COOKIE, setSessionCookie, type ActiveSession } from './sessions.ts';

declare module 'fastify' {
  interface FastifyRequest {
    // The signed-in session, set by the gate; null when signed out.
    accessSession: ActiveSession | null;
  }
}

/**
 * The gate in front of every route, the not-found handler included (MOQ-4 design D8; spec
 * user-access "Sign-in required"). Signed out, a page request is sent to `/sign-in` with 303,
 * and anything else (every `/api/*` call, any other method) gets 401 with no data. A signed-in
 * request to `/sign-in` goes to `/`. Every `/api/*` answer carries `Cache-Control: no-store`.
 * Registered on the root instance so its hook covers every route.
 */
export function registerGate(app: FastifyInstance, options: AccessOptions): void {
  app.decorateRequest('accessSession', null);
  app.addHook('onRequest', async (request, reply) => {
    const path = requestPath(request);
    if (isApiPath(path)) reply.header('cache-control', 'no-store');
    const read = request.method === 'GET' || request.method === 'HEAD';
    const publicPath = isPublic(request.method, path);
    // Public paths need no session lookup, except the sign-in page, which a signed-in owner skips.
    if (publicPath && path !== '/sign-in') return;

    const secret = request.cookies[SESSION_COOKIE];
    const session = secret
      ? await findSession(options.db, secret, options.now(), options.sessionDays)
      : null;
    request.accessSession = session;
    if (session?.renewed && secret) setSessionCookie(reply, secret, options.sessionDays);

    if (session) {
      if (path === '/sign-in' && read) return reply.redirect('/', 303);
      return;
    }
    if (publicPath) return;
    if (read && !isApiPath(path)) return reply.redirect('/sign-in', 303);
    return reply.code(401).send({ error: 'sign-in required' });
  });
}
