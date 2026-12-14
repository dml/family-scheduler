import { requireUser } from '@/lib/auth/session';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const local = env().DATA_BACKEND !== 'google';
  return (
    <main className="narrow stack">
      <h1>Connect your Google account</h1>
      <p className="muted">
        {user.name}, your calendars and task sheet stay in your Google account. The app sees only the calendars you choose and only the files it creates itself.
      </p>
      {local ? <p className="muted">Local mode (DATA_BACKEND=local): Google is not needed.</p> : null}
      {error ? <p className="error">Could not connect: {error}</p> : null}
      <a className="button primary" href="/api/google/connect">
        Connect Google account
      </a>
    </main>
  );
}
