import { authenticationOptions } from '@/lib/auth/passkeys';
import { getSession } from '@/lib/auth/session';

export const runtime = 'nodejs';

export async function POST() {
  const options = await authenticationOptions();
  const session = await getSession();
  session.challenge = options.challenge;
  await session.save();
  return Response.json(options);
}
