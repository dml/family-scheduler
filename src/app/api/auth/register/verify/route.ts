import type { RegistrationResponseJSON } from '@simplewebauthn/server';
import { verifyRegistration } from '@/lib/auth/passkeys';
import { getSession } from '@/lib/auth/session';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

/** Finishes passkey registration, activates the person and signs them in. Next step: connect Google. */
export async function POST(req: Request) {
  const response = (await req.json()) as RegistrationResponseJSON;
  const { repo } = getServices();
  const session = await getSession();
  if (!session.pendingUserId || !session.challenge) return Response.json({ error: 'Zacznij rejestrację od nowa' }, { status: 400 });

  const user = await repo.getUser(session.pendingUserId);
  if (!user) return Response.json({ error: 'Nie znaleziono osoby' }, { status: 404 });
  try {
    await verifyRegistration(repo, user, response, session.challenge);
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 400 });
  }
  if (session.pendingInviteId) await repo.markInviteUsed(session.pendingInviteId);
  if (user.status !== 'active') await repo.updateUser(user.id, { status: 'active' });

  session.userId = user.id;
  session.pendingUserId = undefined;
  session.pendingInviteId = undefined;
  session.challenge = undefined;
  await session.save();
  return Response.json({ next: '/connect' });
}
