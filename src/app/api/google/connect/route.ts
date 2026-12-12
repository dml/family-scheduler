import { currentUser, getSession } from '@/lib/auth/session';
import { randomSecret } from '@/lib/crypto/cells';
import { env } from '@/lib/env';
import { googleAuthUrl } from '@/lib/google/oauth';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';

/** Step 3 of first login: send the person to Google to connect their own account. */
export async function GET() {
  const user = await currentUser();
  const e = env();
  if (!user) return Response.redirect(`${e.APP_URL}/login`, 303);

  if (e.DATA_BACKEND !== 'google') {
    // Local development: no Google; create the local "task sheet" and continue.
    await getServices().personal.ensureTaskSheet(user.id, user.name);
    return Response.redirect(`${e.APP_URL}/connect/calendars`, 303);
  }

  const session = await getSession();
  session.oauthState = randomSecret(16);
  await session.save();
  return Response.redirect(googleAuthUrl(session.oauthState), 303);
}
