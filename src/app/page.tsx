import { redirect } from 'next/navigation';
import { GoogleSignIn } from '@/components/GoogleSignIn';
import { currentUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

/**
 * Public homepage (Google's OAuth verification requires one that describes the app, not just a login).
 * Signed-in people go straight to their week.
 */
export default async function Home() {
  if (await currentUser()) redirect('/week');
  return (
    <>
      <main className="narrow stack" style={{ maxWidth: 640 }}>
        <h1>Family Scheduler</h1>
        <p>
          Prywatna aplikacja jednej rodziny do planowania tygodnia: kalendarze, obowiązki i zadania dzieci, drukowany plan tygodnia oraz wspólny kalendarz
          rodzinny (urlopy, ferie, zajęcia) z ostrzeżeniem, gdy ktoś jest już zajęty.
        </p>
        <p className="muted" lang="en">
          A private app for one family&apos;s weekly planning: each member&apos;s calendars, kids&apos; duties and to-dos, a printable weekly sheet, and a shared family
          calendar that warns when someone is already busy. Access is by invitation only.
        </p>
        <h2>Jak korzysta z Google / How it uses Google</h2>
        <ul className="stack" style={{ paddingLeft: 20, gap: 6 }}>
          <li>
            <strong>Logowanie / Sign-in</strong>: Twój adres e-mail Google identyfikuje Cię w rodzinie. <span lang="en">Your Google email identifies you in the family.</span>
          </li>
          <li>
            <strong>Google Calendar</strong>: lista Twoich kalendarzy, aby wybrać, które pokazywać; wydarzenia z wybranych kalendarzy w planie tygodnia; dodawanie
            wydarzeń i wspólnych wydarzeń rodzinnych z zaproszonymi osobami.{' '}
            <span lang="en">Lists your calendars so you choose which to show, shows their events in your week, and adds events and shared family events with invited family members.</span>
          </li>
          <li>
            <strong>Google Drive</strong>: tylko arkusz „Family Scheduler – imię”, który aplikacja sama tworzy na Twoje zadania.{' '}
            <span lang="en">Only the &quot;Family Scheduler – name&quot; spreadsheet the app creates for your to-dos.</span>
          </li>
        </ul>
        <p>Dane zostają na Twoim koncie Google. Nie sprzedajemy ich, nie pokazujemy reklam. <span lang="en">Your data stays in your Google account; no ads, no selling.</span></p>
        <GoogleSignIn />
        <p className="muted">Nie masz konta w rodzinie? Poproś rodzica o link z zaproszeniem. <span lang="en">Invitation only.</span></p>
      </main>
      <footer className="site">
        <a href="/privacy">Polityka prywatności / Privacy Policy</a>
      </footer>
    </>
  );
}
