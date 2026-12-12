import { currentUser, getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { exchangeCode } from '@/lib/google/oauth';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

/** Google redirects here after consent: store the encrypted refresh token, create the task sheet. */
export async function GET(req: Request) {
  const e = env();
  const url = new URL(req.url);
  const user = await currentUser();
  if (!user) return Response.redirect(`${e.APP_URL}/login`, 303);

  const session = await getSession();
  const state = url.searchParams.get('state');
  const code = url.searchParams.get('code');
  if (!state || state !== session.oauthState || !code) return Response.redirect(`${e.APP_URL}/connect?error=state`, 303);
  session.oauthState = undefined;
  await session.save();

  try {
    const { repo, personal } = getServices();
    const { refreshToken, email } = await exchangeCode(code);
    await repo.upsertGoogleLink(user.id, { googleEmail: email, refreshToken });
    await personal.ensureTaskSheet(user.id, user.name);
  } catch (err) {
    return Response.redirect(`${e.APP_URL}/connect?error=${encodeURIComponent((err as Error).message)}`, 303);
  }
  return Response.redirect(`${e.APP_URL}/connect/calendars`, 303);
}
