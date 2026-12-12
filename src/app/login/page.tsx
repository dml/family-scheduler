import { PasskeyLogin } from '@/components/PasskeyButtons';

export default function LoginPage() {
  return (
    <main className="narrow stack">
      <h1>Family Scheduler</h1>
      <p className="muted">Zaloguj się kluczem dostępu zapisanym na Twoim iPhonie, iPadzie lub Macu.</p>
      <PasskeyLogin />
      <p className="muted">Nie masz jeszcze klucza? Poproś rodzica o link z zaproszeniem.</p>
    </main>
  );
}
