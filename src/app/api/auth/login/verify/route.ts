import type { AuthenticationResponseJSON } from '@simplewebauthn/server';
import { verifyAuthentication } from '@/lib/auth/passkeys';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

export async function POST(req: Request) {
  const response = (await req.json()) as AuthenticationResponseJSON;
  const { repo } = getServices();
  const session = await getSession();
  if (!session.challenge) return Response.json({ error: 'Spróbuj ponownie' }, { status: 400 });
  try {
    const userId = await verifyAuthentication(repo, response, session.challenge);
    const user = await repo.getUser(userId);
    if (!user || user.status !== 'active') throw new Error('Konto nieaktywne');
    session.userId = user.id;
    session.challenge = undefined;
    await session.save();
    const link = await repo.getGoogleLink(user.id);
    return Response.json({ next: link?.refreshToken || env().DATA_BACKEND !== 'google' ? '/week' : '/connect' });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 401 });
  }
}
