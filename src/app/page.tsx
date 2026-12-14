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
          A private app for one family&apos;s weekly planning: each member&apos;s calendars, kids&apos; duties and to-dos, a printable weekly sheet, and a shared family
          calendar (vacations, school holidays, activities) that warns when someone is already busy.
        </p>
        <h2>How it uses Google</h2>
        <ul className="stack" style={{ paddingLeft: 20, gap: 6 }}>
          <li>
            <strong>Sign-in</strong>: your Google email identifies you in the family.
          </li>
          <li>
            <strong>Google Calendar</strong>: lists your calendars so you choose which to show, shows their events in your week, and adds events and shared family
            events with invited family members.
          </li>
          <li>
            <strong>Google Drive</strong>: only the &quot;Family Scheduler – name&quot; spreadsheet the app creates for your to-dos.
          </li>
        </ul>
        <p>Your data stays in your Google account. No ads, no selling.</p>
        <GoogleSignIn />
        <p className="muted">Not in the family yet? Ask a parent for an invitation link.</p>
      </main>
      <footer className="site">
        <a href="/privacy">Privacy Policy</a>
      </footer>
    </>
  );
}
