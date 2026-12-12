import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';

export async function POST() {
  const session = await getSession();
  session.destroy();
  return Response.redirect(`${env().APP_URL}/login`, 303);
}
