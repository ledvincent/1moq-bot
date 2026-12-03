// The paths that answer without sign-in: one list (MOQ-4 design D8; spec user-access
// "Sign-in required"). Everything else needs a session.
import type { FastifyRequest } from 'fastify';

const PUBLIC_PAGES = new Set(['/sign-in', '/setup']);

const PUBLIC_STEPS = new Set([
  '/api/access/sign-in/options',
  '/api/access/sign-in/verify',
  '/api/access/setup/options',
  '/api/access/setup/verify',
]);

function under(path: string, prefix: string): boolean {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/** Whether a path is the tool's API, `/api` or below. */
export function isApiPath(path: string): boolean {
  return under(path, '/api');
}

/** Whether a path is the unsubscribe page, `/u` or below (built by a later compliance ticket). */
export function isUnsubscribePath(path: string): boolean {
  return under(path, '/u');
}

/**
 * Whether a request answers without sign-in: the unsubscribe path, `GET /health`, the sign-in
 * and setup pages, the UI's built script and style files (code, no data) and the four sign-in
 * and setup steps.
 */
export function isPublic(method: string, path: string): boolean {
  if (isUnsubscribePath(path)) return true;
  if (method === 'GET' || method === 'HEAD') {
    return path === '/health' || PUBLIC_PAGES.has(path) || path.startsWith('/assets/');
  }
  return method === 'POST' && PUBLIC_STEPS.has(path);
}

/**
 * The path the access checks judge a request by. A matched route goes by its own pattern, so an
 * oddly written address (encoded characters, dot segments) cannot reach a signed-in route as a
 * public path. The UI's static files (`/*`) and unknown addresses go by the address itself; they
 * only ever answer files of the built UI or a 404.
 */
export function requestPath(request: FastifyRequest): string {
  const route = request.routeOptions.url;
  if (route && route !== '/*') return route;
  return request.url.split('?')[0] ?? '/';
}
