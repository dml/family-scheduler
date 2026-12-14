import type { Repo, User } from '../system/repo';

export interface LoginAttempt {
  /** Verified email from Google's ID token; undefined in local development (no Google). */
  email?: string;
  /** Already signed in: this is the "connect Google" step, not a login. */
  signedInUserId?: string;
  /** Invite code from /invite/<code>, carried through the Google round trip in the session. */
  inviteCode?: string;
  /** First-admin name from /setup (SETUP_CODE already checked). */
  setupName?: string;
}

export class LoginError extends Error {}

/**
 * Decides who a Google sign-in belongs to. Order matters:
 * a known Google account signs in as its owner; otherwise a valid invite or first-admin setup
 * binds it to a person; anything else is refused (the family is invite-only).
 */
export async function resolveLogin(repo: Repo, a: LoginAttempt): Promise<User> {
  const email = a.email?.toLowerCase();
  const link = email ? (await repo.listGoogleLinks()).find((l) => l.googleEmail.toLowerCase() === email && l.refreshToken) : undefined;

  if (a.signedInUserId) {
    if (link && link.userId !== a.signedInUserId) throw new LoginError('To konto Google jest już połączone z inną osobą w rodzinie');
    const user = await repo.getUser(a.signedInUserId);
    if (!user) throw new LoginError('Nie znaleziono osoby');
    return user;
  }

  if (link) {
    const user = await repo.getUser(link.userId);
    if (user?.status !== 'active') throw new LoginError('To konto jest nieaktywne');
    return user;
  }

  if (a.inviteCode) {
    const invite = await repo.findValidInvite(a.inviteCode);
    const user = invite ? await repo.getUser(invite.userId) : undefined;
    if (!invite || !user) throw new LoginError('Zaproszenie jest nieważne lub wygasło. Poproś rodzica o nowy link.');
    await repo.markInviteUsed(invite.id);
    return user.status === 'active' ? user : repo.updateUser(user.id, { status: 'active' });
  }

  if (a.setupName) {
    if (await repo.hasActiveAdmin()) throw new LoginError('Administrator już istnieje — poproś o zaproszenie');
    return repo.createUser({ name: a.setupName, role: 'admin', status: 'active' });
  }

  throw new LoginError('Tego konta Google nie ma w rodzinie. Poproś rodzica o link z zaproszeniem.');
}
