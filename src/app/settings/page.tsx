import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { requireUser } from '@/lib/auth/session';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

async function saveCalendars(formData: FormData) {
  'use server';
  const user = await requireUser();
  const read = formData.getAll('read').map(String);
  const write = String(formData.get('write') ?? '') || read[0];
  const family = String(formData.get('family') ?? '') || undefined;
  await getServices().weeks.saveCalendarSettings(user, { readCalendarIds: read, writeCalendarId: write, familyCalendarId: family });
  revalidatePath('/settings');
  redirect('/week');
}

/** Each person's calendars: which ones the app shows, the personal one (new events) and the shared family one. */
export default async function SettingsPage() {
  const user = await requireUser();
  const { personal, repo, weeks } = getServices();
  const calendars = await personal.listCalendars(user.id);
  const link = await repo.getGoogleLink(user.id);
  const fam = await weeks.familyCalendar();
  const familyId = link?.familyCalendarId;
  const selected = new Set(link?.readCalendarIds ?? calendars.filter((c) => c.primary).map((c) => c.id));
  return (
    <main className="narrow stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Settings</h1>
        <a className="button" href="/week">← Week</a>
      </div>
      <p className="muted">
        <strong>Personal</strong>: your own events (trainings, lessons…); you can invite others to them. <strong>Family</strong>: the calendar the whole family shares
        (vacations, school holidays) — shared with you in Google Calendar.
        {user.role === 'admin' ? ' As a parent, your choice also sets the family calendar the app writes to.' : ''}
      </p>
      {fam && !familyId ? <p className="muted">Without a Family calendar here, you get family events as invitations instead.</p> : null}
      <form action={saveCalendars} className="stack">
        <table>
          <thead>
            <tr>
              <th>Calendar</th>
              <th>Show</th>
              <th>Personal</th>
              <th>Family</th>
            </tr>
          </thead>
          <tbody>
            {calendars.map((c) => (
              <tr key={c.id}>
                <td>{c.name}</td>
                <td>
                  <input type="checkbox" name="read" value={c.id} defaultChecked={selected.has(c.id)} aria-label={`Show ${c.name}`} />
                </td>
                <td>
                  <input type="radio" name="write" value={c.id} defaultChecked={(link?.writeCalendarId ?? calendars.find((x) => x.primary)?.id) === c.id} aria-label={`${c.name} is my personal calendar`} />
                </td>
                <td>
                  <input type="radio" name="family" value={c.id} defaultChecked={familyId === c.id} aria-label={`${c.name} is the family calendar`} />
                </td>
              </tr>
            ))}
            <tr>
              <td className="muted">No family calendar</td>
              <td />
              <td />
              <td>
                <input type="radio" name="family" value="" defaultChecked={!familyId} aria-label="No family calendar" />
              </td>
            </tr>
          </tbody>
        </table>
        <button className="primary" type="submit">
          Save
        </button>
      </form>
    </main>
  );
}
