import { LoginError, resolveLogin } from '@/lib/auth/googleLogin';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { exchangeCode } from '@/lib/google/oauth';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

/** Google redirects here: work out who signed in, store the encrypted refresh token, start the session. */
export async function GET(req: Request) {
  const e = env();
  const url = new URL(req.url);
  const session = await getSession();
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  const fail = (message: string) => Response.redirect(`${e.APP_URL}/login?error=${encodeURIComponent(message)}`, 303);
  if (!state || state !== session.oauthState || !code) return fail('Logowanie przerwane, spróbuj jeszcze raz');

  const { inviteCode, setupName } = session;
  Object.assign(session, { oauthState: undefined, inviteCode: undefined, setupName: undefined });
  await session.save();

  const { repo, personal } = getServices();
  let next = '/week';
  try {
    const { refreshToken, email } = await exchangeCode(code);
    const user = await resolveLogin(repo, { email, signedInUserId: session.userId, inviteCode, setupName });
    const link = await repo.upsertGoogleLink(user.id, { googleEmail: email, refreshToken });
    await personal.ensureTaskSheet(user.id, user.name);
    if (!link.readCalendarIds.length) next = '/connect/calendars';
    session.userId = user.id;
    await session.save();
  } catch (err) {
    if (err instanceof LoginError) return fail(err.message);
    return fail(`Nie udało się zalogować: ${(err as Error).message}`);
  }
  return Response.redirect(`${e.APP_URL}${next}`, 303);
}
