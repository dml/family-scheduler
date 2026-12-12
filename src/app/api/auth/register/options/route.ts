import { timingSafeEqual } from 'node:crypto';
import { registrationOptions } from '@/lib/auth/passkeys';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

function sameSecret(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Starts passkey registration for either
 *   { mode: 'setup', name, setupCode }  – the first admin (only while no active admin exists), or
 *   { mode: 'invite', code }            – a family member opening their invite link.
 */
export async function POST(req: Request) {
  const body = (await req.json()) as { mode: 'setup' | 'invite'; name?: string; setupCode?: string; code?: string };
  const { repo } = getServices();
  const session = await getSession();

  let userId: string | undefined;
  if (body.mode === 'setup') {
    const setupCode = env().SETUP_CODE;
    if (!setupCode || !body.setupCode || !sameSecret(setupCode, body.setupCode)) return Response.json({ error: 'Zły kod konfiguracji' }, { status: 403 });
    if (await repo.hasActiveAdmin()) return Response.json({ error: 'Administrator już istnieje — poproś o zaproszenie' }, { status: 409 });
    const pending = session.pendingUserId ? await repo.getUser(session.pendingUserId) : undefined;
    const user = pending?.status === 'invited' && pending.role === 'admin' ? pending : await repo.createUser({ name: body.name?.trim() || 'Admin', role: 'admin' });
    userId = user.id;
    session.pendingInviteId = undefined;
  } else {
    const invite = body.code ? await repo.findValidInvite(body.code) : undefined;
    if (!invite) return Response.json({ error: 'Zaproszenie jest nieważne lub wygasło' }, { status: 404 });
    userId = invite.userId;
    session.pendingInviteId = invite.id;
  }

  const user = await repo.getUser(userId);
  if (!user) return Response.json({ error: 'Nie znaleziono osoby' }, { status: 404 });
  const options = await registrationOptions(repo, user);
  session.pendingUserId = user.id;
  session.challenge = options.challenge;
  await session.save();
  return Response.json(options);
}
