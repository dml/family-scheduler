import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { requireAdmin } from '@/lib/auth/session';
import type { CalEvent } from '@/lib/domain/types';
import { addDays, ddmm, todayIn } from '@/lib/domain/week';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';
import type { Conflict, FamilyEventInput } from '@/lib/services/weekService';

export const dynamic = 'force-dynamic';

const WEEKS_SHOWN = 8;
const FLASH = 'fs_family';

/** The last submitted form and its conflicts, kept for one page view so the admin can confirm "add anyway". */
interface Flash {
  eventId?: string;
  input: FamilyEventInput;
  conflicts: Conflict[];
  unchecked: string[];
}

function readForm(formData: FormData): { eventId?: string; input: FamilyEventInput; force: boolean } {
  const s = (k: string) => String(formData.get(k) ?? '').trim();
  const allDay = formData.get('allDay') === 'on';
  return {
    eventId: s('eventId') || undefined,
    force: formData.get('force') === '1',
    input: {
      title: s('title'),
      date: s('date'),
      allDay,
      start: allDay ? undefined : s('start') || undefined,
      end: allDay ? undefined : s('end') || undefined,
      endDate: allDay ? s('endDate') || undefined : undefined,
      personIds: formData.getAll('personIds').map(String),
    },
  };
}

async function save(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  const { weeks } = getServices();
  const { eventId, input, force } = readForm(formData);
  const res = eventId ? await weeks.updateFamilyEvent(actor, eventId, input, force) : await weeks.addFamilyEvent(actor, input, force);
  const jar = await cookies();
  if ('event' in res) {
    jar.delete(FLASH);
    revalidatePath('/family');
    redirect('/family');
  }
  const flash: Flash = { eventId, input, ...res };
  jar.set(FLASH, JSON.stringify(flash), { httpOnly: true, sameSite: 'lax', secure: env().APP_URL.startsWith('https://'), maxAge: 300, path: '/family' });
  redirect(eventId ? `/family?edit=${encodeURIComponent(eventId)}` : '/family');
}

async function remove(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  await getServices().weeks.deleteFamilyEvent(actor, String(formData.get('eventId')));
  revalidatePath('/family');
}

const when = (e: Pick<CalEvent, 'date' | 'start' | 'end' | 'allDay' | 'endDate'>) =>
  e.allDay || !e.start
    ? e.endDate && e.endDate !== e.date
      ? `${ddmm(e.date)}–${ddmm(e.endDate)}`
      : `${ddmm(e.date)}, all day`
    : `${ddmm(e.date)} ${e.start}${e.end ? `–${e.end}` : ''}`;

/** Admins plan shared family events: each event is for chosen family members, who get it on their own Google calendars. */
export default async function FamilyPage({ searchParams }: { searchParams: Promise<{ edit?: string }> }) {
  const actor = await requireAdmin();
  const { repo, weeks } = getServices();
  const { edit } = await searchParams;
  const fam = await weeks.familyCalendar();
  const users = (await repo.listUsers()).filter((u) => u.status === 'active');
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const today = todayIn(env().APP_TIMEZONE);
  const events = fam ? await weeks.listFamilyEvents(actor, today, addDays(today, WEEKS_SHOWN * 7)) : [];

  const raw = (await cookies()).get(FLASH)?.value;
  const flash = raw ? (JSON.parse(raw) as Flash) : undefined;
  const editing = edit ? events.find((e) => e.id === edit) : undefined;
  const form: Partial<FamilyEventInput> & { eventId?: string } =
    flash && flash.eventId === (edit || undefined)
      ? { eventId: flash.eventId, ...flash.input }
      : editing
        ? { eventId: editing.id, ...editing, personIds: editing.attendeeIds }
        : { personIds: users.map((u) => u.id) };
  const pending = flash && flash.eventId === (edit || undefined) ? flash : undefined;

  return (
    <main className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Family events</h1>
        <a className="button" href="/week">← Week</a>
      </div>

      {!fam ? (
        <p className="error">
          First choose the family calendar in <a href="/admin">settings</a>.
        </p>
      ) : (
        <>
          <section className="card">
            <h2 style={{ marginTop: 0 }}>Next {WEEKS_SHOWN} weeks</h2>
            {events.length === 0 ? <p className="muted">No events.</p> : null}
            <table>
              <tbody>
                {events.map((e) => (
                  <tr key={e.id}>
                    <td>{when(e)}</td>
                    <td><strong>{e.title}</strong></td>
                    <td>{(e.attendeeIds ?? []).map((id) => nameOf.get(id)).filter(Boolean).join(', ') || <span className="muted">no family members</span>}</td>
                    <td className="row">
                      <a className="button" href={`/family?edit=${encodeURIComponent(e.id)}`}>Edit</a>
                      <form action={remove}>
                        <input type="hidden" name="eventId" value={e.id} />
                        <button type="submit">Delete</button>
                      </form>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>

          <section className="card">
            <h2 style={{ marginTop: 0 }}>{form.eventId ? 'Edit event' : 'New event'}</h2>
            {pending ? (
              <div className="stack" role="alert">
                {pending.conflicts.length ? <p className="error">Busy at that time:</p> : null}
                <ul>
                  {pending.conflicts.map((c, i) => (
                    <li key={i}>
                      <strong>{c.name}</strong>: {c.title} ({when(c)})
                    </li>
                  ))}
                </ul>
                {pending.unchecked.length ? <p className="muted">Could not check the calendar of: {pending.unchecked.join(', ')}.</p> : null}
              </div>
            ) : null}
            <form action={save} className="stack">
              {form.eventId ? <input type="hidden" name="eventId" value={form.eventId} /> : null}
              <label>Title<input name="title" required defaultValue={form.title} /></label>
              <div className="row">
                <label>Day<input type="date" name="date" required defaultValue={form.date} /></label>
                <label>From<input type="time" name="start" defaultValue={form.start} /></label>
                <label>To<input type="time" name="end" defaultValue={form.end} /></label>
              </div>
              <div className="row">
                <label style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <input type="checkbox" name="allDay" defaultChecked={form.allDay} /> All day / several days
                </label>
                <label>Last day<input type="date" name="endDate" defaultValue={form.endDate} /></label>
              </div>
              <fieldset className="row">
                <legend>For whom</legend>
                {users.map((u) => (
                  <label key={u.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
                    <input type="checkbox" name="personIds" value={u.id} defaultChecked={form.personIds?.includes(u.id)} /> {u.name}
                  </label>
                ))}
              </fieldset>
              <div className="row">
                <button className="primary" type="submit">{form.eventId ? 'Save' : 'Add'}</button>
                {pending ? (
                  <button type="submit" name="force" value="1">Add anyway</button>
                ) : null}
                {form.eventId ? <a className="button" href="/family">Cancel</a> : null}
              </div>
            </form>
          </section>
        </>
      )}
    </main>
  );
}
