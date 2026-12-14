import 'server-only';
import { getIronSession, type SessionOptions } from 'iron-session';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { env } from '../env';
import { getServices } from '../server';
import type { User } from '../system/repo';

/**
 * Sessions live in a signed, encrypted cookie (no session table in the system sheet).
 * The Google OAuth state, and the invite or setup a sign-in is for, ride in the same cookie.
 */
export interface SessionData {
  userId?: string;
  oauthState?: string;
  /** Set by /invite/<code> or /setup before going to Google; used once by the callback. */
  inviteCode?: string;
  setupName?: string;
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
