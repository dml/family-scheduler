import { getSession } from '@/lib/auth/session';
import { LoginError, resolveLogin } from '@/lib/auth/googleLogin';
import { randomSecret } from '@/lib/crypto/cells';
import { env } from '@/lib/env';
import { googleAuthUrl } from '@/lib/google/oauth';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

/**
 * Every sign-in starts here: plain login, an invite (`?invite=<code>`), first-admin setup
 * (setupName already in the session from /setup), or connecting Google again while signed in.
 */
export async function GET(req: Request) {
  const e = env();
  const session = await getSession();
  const invite = new URL(req.url).searchParams.get('invite');
  if (invite) session.inviteCode = invite;

  if (e.DATA_BACKEND !== 'google') {
    // Local development: no Google. Invites and setup sign in directly; plain login uses the /login picker.
    try {
      const user = await resolveLogin(getServices().repo, { signedInUserId: session.userId, inviteCode: session.inviteCode, setupName: session.setupName });
      await getServices().personal.ensureTaskSheet(user.id, user.name);
      Object.assign(session, { userId: user.id, inviteCode: undefined, setupName: undefined });
      await session.save();
      return Response.redirect(`${e.APP_URL}/connect/calendars`, 303);
    } catch (err) {
      if (!(err instanceof LoginError)) throw err;
      return Response.redirect(`${e.APP_URL}/login?error=${encodeURIComponent(err.message)}`, 303);
    }
  }

  session.oauthState = randomSecret(16);
  await session.save();
  return Response.redirect(googleAuthUrl(session.oauthState), 303);
}
