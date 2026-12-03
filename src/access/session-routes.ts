import { eq } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { AccessOptions } from './deps.ts';
import { appUser } from './schema.ts';
import { clearSessionCookie, endSession } from './sessions.ts';

/**
 * `GET /api/access/session` (the owner's display name) and `POST /api/access/sign-out`, which
 * ends this device's session only (MOQ-4 design D6). Both are behind the gate.
 */
export function registerSessionRoutes(app: FastifyInstance, options: AccessOptions): void {
  app.get('/api/access/session', async (request, reply) => {
    const session = request.accessSession;
    if (!session) return reply.code(401).send({ error: 'sign-in required' });
    const [user] = await options.db
      .select({ displayName: appUser.displayName })
      .from(appUser)
      .where(eq(appUser.id, session.userId));
    return { displayName: user?.displayName ?? null };
  });

  app.post('/api/access/sign-out', async (request, reply) => {
    const session = request.accessSession;
    if (!session) return reply.code(401).send({ error: 'sign-in required' });
    await endSession(options.db, session.id);
    clearSessionCookie(reply);
    return reply.code(204).send();
  });
}
