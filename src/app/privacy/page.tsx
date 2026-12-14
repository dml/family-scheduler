import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Privacy Policy – Family Scheduler' };

const CONTACT = 'dmitry.larkin@gmail.com';
const UPDATED = '14 December 2026';

/** Public privacy policy (linked from the homepage and Google's consent screen). English for Google's review, Polish summary first. */
export default function PrivacyPage() {
  return (
    <main className="narrow stack" style={{ maxWidth: 720 }}>
      <h1>Polityka prywatności / Privacy Policy</h1>
      <p className="muted">Family Scheduler · family.larkin.link · {UPDATED}</p>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>W skrócie (PL)</h2>
        <p>
          Family Scheduler to prywatna aplikacja jednej rodziny, dostępna tylko na zaproszenie. Korzysta z Twojego konta Google, aby Cię zalogować, pokazać wydarzenia
          z wybranych kalendarzy, dodawać wydarzenia (także wspólne wydarzenia rodzinne) i prowadzić arkusz z zadaniami, który sama tworzy na Twoim Dysku. Dane
          Google służą wyłącznie do tych funkcji: nie sprzedajemy ich, nie używamy do reklam ani do trenowania AI. Rodzic może opcjonalnie podłączyć asystenta AI
          Claude Code (Anthropic), który na jego prośbę czyta i zmienia plany rodziny. Dostęp możesz
          w każdej chwili cofnąć na myaccount.google.com/permissions. Kontakt: {CONTACT}.
        </p>
      </section>

      <h2>1. Who we are</h2>
      <p>
        Family Scheduler (&quot;the app&quot;, family.larkin.link) is a private, invitation-only web app run by one family for its own members to plan their week. It is not
        offered to the public. Contact: <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
      </p>

      <h2>2. Google user data the app accesses</h2>
      <ul>
        <li><strong>Basic profile</strong> (<code>openid</code>, <code>email</code>): your Google email address, to recognise which family member is signing in.</li>
        <li><strong>Your calendar list</strong> (<code>calendar.calendarlist.readonly</code>): names and ids of your calendars, so you can choose which ones the app shows.</li>
        <li>
          <strong>Calendar events</strong> (<code>calendar.events</code>): events of the calendars you chose, to show them in your weekly plan and printed sheet and to
          warn about clashes; creating events you add in the app; and, for the parent who owns the family calendar, creating, changing and deleting shared family events
          with family members as guests.
        </li>
        <li><strong>Google Drive</strong> (<code>drive.file</code>): only the &quot;Family Scheduler – your name&quot; spreadsheet the app creates for your to-dos. It cannot see any other file.</li>
      </ul>

      <h2>3. How the data is used</h2>
      <p>
        Only to provide the app&apos;s user-facing features described above: signing in, showing each person&apos;s week, adding events and to-dos, shared family events and
        clash warnings, and the printable weekly sheet. Family members see each other&apos;s plans only as the app&apos;s family roles allow (parents see everyone; children see
        children). Data is read when you use the app and is not used for anything else.
      </p>
      <p>
        <strong>AI assistant (parents only, optional).</strong> A parent can connect Claude Code, an AI assistant made by Anthropic, to the app with a personal access
        token. On that parent&apos;s request it reads and changes the family&apos;s plans through the same rules as the app (for example &quot;add swimming for Jegor on
        Tuesday&quot;), so the events and to-dos involved are sent to Anthropic&apos;s service under that parent&apos;s Anthropic account. Children cannot use this.
      </p>

      <h2>4. Storage and security</h2>
      <ul>
        <li>Your events and to-dos stay in your own Google account (your calendars and your task spreadsheet). The app does not keep copies of calendar events.</li>
        <li>
          The app stores, encrypted with AES-256-GCM in one spreadsheet owned by the family administrator: family member names and roles, your Google email, the Google
          refresh token that lets the app act for you, which calendars you chose, and the children&apos;s points. The encryption key is kept only in the hosting
          environment&apos;s secrets.
        </li>
        <li>The app runs on Amazon Web Services (AWS Amplify) over HTTPS. Sign-in sessions are encrypted cookies.</li>
      </ul>

      <h2>5. Sharing</h2>
      <p>
        Google user data is not sold, not used for advertising, and not shared with or transferred to third parties except as described for the optional AI
        assistant above, which a parent uses to run the app&apos;s own features. The app does not use Google user data to develop, improve or train generalized AI
        or machine-learning models. Nobody reads your data except as needed for security, to comply with law, or when you ask for help with your account.
        Family events you are invited to are shared with the other invited family members by Google Calendar itself.
      </p>

      <h2>6. Google API Services User Data Policy</h2>
      <p>
        Family Scheduler&apos;s use and transfer to any other app of information received from Google APIs will adhere to the{' '}
        <a href="https://developers.google.com/terms/api-services-user-data-policy">Google API Services User Data Policy</a>, including the Limited Use requirements.
      </p>

      <h2>7. Your choices and deletion</h2>
      <ul>
        <li>You can revoke the app&apos;s access at any time at <a href="https://myaccount.google.com/permissions">myaccount.google.com/permissions</a>; the app then can no longer read or change anything in your account.</li>
        <li>
          Ask the administrator ({CONTACT}) to remove you: your record and stored token are deleted from the app&apos;s encrypted spreadsheet. Your own calendars and task
          spreadsheet remain yours in your Google account; delete them there if you wish.
        </li>
      </ul>

      <h2>8. Changes</h2>
      <p>If this policy changes, the date above is updated and family members are told before the change applies.</p>

      <p><a href="/">← Family Scheduler</a></p>
    </main>
  );
}
