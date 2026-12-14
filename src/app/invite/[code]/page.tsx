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
        <h1>Zaproszenie nieważne</h1>
        <p className="muted">Link wygasł albo został już użyty. Poproś rodzica o nowy.</p>
      </main>
    );
  }
  return (
    <main className="narrow stack">
      <h1>Cześć, {user.name}!</h1>
      <p className="muted">Zaloguj się swoim kontem Google. Od teraz to nim będziesz się logować, a Twoje kalendarze i arkusz z zadaniami zostaną na tym koncie.</p>
      <GoogleSignIn href={`/api/google/connect?invite=${encodeURIComponent(code)}`} />
    </main>
  );
}
