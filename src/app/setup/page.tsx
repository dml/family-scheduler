import { timingSafeEqual } from 'node:crypto';
import { redirect } from 'next/navigation';
import { GoogleG } from '@/components/GoogleSignIn';
import { getSession } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

function sameSecret(a: string, b: string) {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/** Checks SETUP_CODE, then the first admin signs in with Google (the callback creates the account). */
async function start(formData: FormData) {
  'use server';
  const setupCode = env().SETUP_CODE;
  const given = String(formData.get('setupCode') ?? '');
  if (!setupCode || !sameSecret(setupCode, given)) redirect('/setup?error=code');
  if (await getServices().repo.hasActiveAdmin()) redirect('/login');
  const session = await getSession();
  session.setupName = String(formData.get('name') ?? '').trim() || 'Admin';
  await session.save();
  redirect('/api/google/connect');
}

/** First admin only: works while no active admin exists and SETUP_CODE is set. */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await getServices().repo.hasActiveAdmin()) redirect('/login');
  const { error } = await searchParams;
  return (
    <main className="narrow stack">
      <h1>Pierwsze uruchomienie</h1>
      <p className="muted">Utwórz konto pierwszego rodzica i zaloguj się swoim kontem Google. Kod konfiguracji jest w ustawieniach serwera (SETUP_CODE).</p>
      {error ? <p className="error" role="alert">Zły kod konfiguracji</p> : null}
      <form action={start} className="stack">
        <label>Imię<input name="name" required autoComplete="given-name" /></label>
        <label>Kod konfiguracji<input name="setupCode" type="password" required autoComplete="off" /></label>
        <button className="gsi" type="submit"><GoogleG /> Dalej: zaloguj się przez Google</button>
      </form>
    </main>
  );
}
