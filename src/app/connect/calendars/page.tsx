import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/session';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

async function saveCalendars(formData: FormData) {
  'use server';
  const user = await requireUser();
  const read = formData.getAll('read').map(String);
  const write = String(formData.get('write') ?? '') || read[0];
  await getServices().repo.upsertGoogleLink(user.id, { readCalendarIds: read, writeCalendarId: write });
  redirect('/week');
}

/** Step 4 of first login: pick which existing calendars the app shows, and where new events go. */
export default async function CalendarsPage() {
  const user = await requireUser();
  const { personal, repo } = getServices();
  const calendars = await personal.listCalendars(user.id);
  const link = await repo.getGoogleLink(user.id);
  const selected = new Set(link?.readCalendarIds ?? calendars.filter((c) => c.primary).map((c) => c.id));
  return (
    <main className="narrow stack">
      <h1>Wybierz kalendarze</h1>
      <form action={saveCalendars} className="stack">
        <table>
          <thead>
            <tr>
              <th>Kalendarz</th>
              <th>Pokazuj</th>
              <th>Nowe wydarzenia</th>
            </tr>
          </thead>
          <tbody>
            {calendars.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>
                  <input type="checkbox" name="read" value={c.id} defaultChecked={selected.has(c.id)} aria-label={`Pokazuj ${c.name}`} />
                </td>
                <td>
                  <input type="radio" name="write" value={c.id} defaultChecked={(link?.writeCalendarId ?? calendars.find((x) => x.primary)?.id) === c.id} aria-label={`Zapisuj w ${c.name}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <button className="primary" type="submit">
          Zapisz
        </button>
      </form>
    </main>
  );
}
