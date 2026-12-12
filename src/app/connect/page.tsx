import { requireUser } from '@/lib/auth/session';
import { env } from '@/lib/env';

export const dynamic = 'force-dynamic';

export default async function ConnectPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const user = await requireUser();
  const { error } = await searchParams;
  const local = env().DATA_BACKEND !== 'google';
  return (
    <main className="narrow stack">
      <h1>Połącz konto Google</h1>
      <p className="muted">
        {user.name}, Twoje kalendarze i arkusz z zadaniami zostaną na Twoim koncie Google. Aplikacja widzi tylko kalendarze, które wybierzesz, i tylko pliki, które sama utworzy.
      </p>
      {local ? <p className="muted">Tryb lokalny (DATA_BACKEND=local): Google nie jest potrzebny.</p> : null}
      {error ? <p className="error">Nie udało się połączyć: {error}</p> : null}
      <a className="button primary" href="/api/google/connect">
        Połącz konto Google
      </a>
    </main>
  );
}
