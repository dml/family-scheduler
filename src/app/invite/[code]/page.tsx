import { PasskeyRegister } from '@/components/PasskeyButtons';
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
        <h1>Zaproszenie nieważne</h1>
        <p className="muted">Link wygasł albo został już użyty. Poproś rodzica o nowy.</p>
      </main>
    );
  }
  return (
    <main className="narrow stack">
      <h1>Cześć, {user.name}!</h1>
      <p className="muted">Utwórz klucz dostępu na swoim urządzeniu. Potem połączysz swoje konto Google.</p>
      <PasskeyRegister mode="invite" code={code} />
    </main>
  );
}
