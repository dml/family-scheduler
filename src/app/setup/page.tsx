import { redirect } from 'next/navigation';
import { PasskeyRegister } from '@/components/PasskeyButtons';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** First admin only: works while no active admin exists and SETUP_CODE is set. */
export default async function SetupPage() {
  if (await getServices().repo.hasActiveAdmin()) redirect('/login');
  return (
    <main className="narrow stack">
      <h1>Pierwsze uruchomienie</h1>
      <p className="muted">Utwórz konto pierwszego rodzica. Kod konfiguracji jest w ustawieniach serwera (SETUP_CODE).</p>
      <PasskeyRegister mode="setup" />
    </main>
  );
}
