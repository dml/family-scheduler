import { GoogleSignIn } from '@/components/GoogleSignIn';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

export default async function InvitePage({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const { repo } = getServices();
  const invite = await repo.findValidInvite(code);
  const user = invite ? await repo.getUser(invite.userId) : undefined;
  if (!invite || !user) {
    return (
      <main className="narrow stack">
        <h1>Invitation not valid</h1>
        <p className="muted">The link has expired or was already used. Ask a parent for a new one.</p>
      </main>
    );
  }
  return (
    <main className="narrow stack">
      <h1>Hi, {user.name}!</h1>
      <p className="muted">Sign in with your Google account. From now on you sign in with it, and your calendars and task sheet stay in that account.</p>
      <GoogleSignIn href={`/api/google/connect?invite=${encodeURIComponent(code)}`} />
    </main>
  );
}
