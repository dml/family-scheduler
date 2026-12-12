import 'server-only';
import { getIronSession, type SessionOptions } from 'iron-session';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from '../env';
import { getServices } from '../server';
import type { User } from '../system/repo';

/**
 * Sessions live in a signed, encrypted cookie (no session table in the system sheet).
 * Short-lived WebAuthn challenges and the OAuth state ride in the same cookie.
 */
export interface SessionData {
  userId?: string;
  /** Pending WebAuthn challenge and what it is for. */
  challenge?: string;
  /** Who is registering a passkey right now (invite or first-admin setup). */
  pendingUserId?: string;
  pendingInviteId?: string;
  oauthState?: string;
}

function sessionOptions(): SessionOptions {
  const e = env();
  return {
    cookieName: 'fs_session',
    password: e.SESSION_SECRET,
    ttl: 60 * 60 * 24 * 30, // 30 days
    cookieOptions: { httpOnly: true, sameSite: 'lax', secure: e.APP_URL.startsWith('https://'), path: '/' },
  };
}

export async function getSession() {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

export async function currentUser(): Promise<User | undefined> {
  const session = await getSession();
  if (!session.userId) return undefined;
  const user = await getServices().repo.getUser(session.userId);
  return user?.status === 'active' ? user : undefined;
}

/** For pages: redirects to /login when nobody is signed in. */
export async function requireUser(): Promise<User> {
  const user = await currentUser();
  if (!user) redirect('/login');
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== 'admin') redirect('/week');
  return user;
}
