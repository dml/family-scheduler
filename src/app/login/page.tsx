import { redirect } from 'next/navigation';
import { GoogleSignIn } from '@/components/GoogleSignIn';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** Local development only (no Google): sign in as any family member. */
async function devLogin(formData: FormData) {
  'use server';
  if (env().DATA_BACKEND !== 'local') return;
  const { repo } = getServices();
  const user = await repo.getUser(String(formData.get('userId')));
  if (!user) return;
  if (user.status !== 'active') await repo.updateUser(user.id, { status: 'active' });
  const session = await getSession();
  session.userId = user.id;
  await session.save();
  redirect('/week');
}

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const { error } = await searchParams;
  const local = env().DATA_BACKEND === 'local';
  const users = local ? await getServices().repo.listUsers() : [];
  return (
    <main className="narrow stack">
      <h1>Family Scheduler</h1>
      {error ? <p className="error" role="alert">{error}</p> : null}
      <GoogleSignIn />
      <p className="muted">Pierwszy raz? Otwórz link z zaproszeniem od rodzica i zaloguj się swoim kontem Google.</p>
      {local ? (
        <form action={devLogin} className="row">
          <label>Tryb lokalny: zaloguj jako
            <select name="userId">
              {users.map((u) => (
                <option key={u.id} value={u.id}>{u.name}</option>
              ))}
            </select>
          </label>
          <button type="submit">Wejdź</button>
        </form>
      ) : null}
      <p className="muted"><a href="/">O aplikacji</a> · <a href="/privacy">Polityka prywatności</a></p>
    </main>
  );
}
