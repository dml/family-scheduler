import { revalidatePath } from 'next/cache';
import { requireUser } from '@/lib/auth/session';
import { buildSheetModel, FAMILY_COLOR } from '@/lib/domain/sheetModel';
import { shiftWeek, todayIn, weekIdOf } from '@/lib/domain/week';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';
import { canView } from '@/lib/services/permissions';

export const dynamic = 'force-dynamic';

const BODY_PX = 640;

async function tick(formData: FormData) {
  'use server';
  const actor = await requireUser();
  await getServices().weeks.completeItem(actor, String(formData.get('personId')), String(formData.get('week')), String(formData.get('itemId')));
  revalidatePath('/week');
}

export default async function WeekPage({ searchParams }: { searchParams: Promise<{ person?: string; week?: string }> }) {
  const actor = await requireUser();
  const params = await searchParams;
  const { repo, weeks } = getServices();
  const people = (await repo.listUsers()).filter((u) => u.status === 'active' && canView(actor, u));
  const personId = params.person ?? (actor.role === 'kid' ? actor.id : (people.find((p) => p.role === 'kid') ?? actor).id);
  const weekId = params.week ?? weekIdOf(todayIn(env().APP_TIMEZONE));
  const week = await weeks.getWeek(actor, personId, weekId);
  const model = buildSheetModel(week, { lang: 'en' });
  const balance = (await repo.listUsers()).find((u) => u.id === personId)?.role === 'kid' ? await repo.balance(personId) : undefined;
  const q = (p: Record<string, string>) => `/week?${new URLSearchParams({ person: personId, week: weekId, ...p })}`;
  const doneIds = new Set(week.items.filter((i) => i.done).map((i) => i.id));

  return (
    <main className="stack" style={{ ['--accent' as string]: model.person.color }}>
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>
          {model.person.name} <span className="muted" style={{ fontSize: 16, fontWeight: 500 }}>{model.title}</span>
        </h1>
        <div className="row">
          {balance !== undefined ? <strong>{balance} pts</strong> : null}
          <a className="button" href={q({ week: shiftWeek(weekId, -1) })}>← Previous</a>
          <a className="button" href={q({ week: weekIdOf(todayIn(env().APP_TIMEZONE)) })}>Today</a>
          <a className="button" href={q({ week: shiftWeek(weekId, 1) })}>Next →</a>
          <a className="button primary" href={`/api/pdf?people=${personId}&week=${weekId}`} target="_blank">Print PDF</a>
          {actor.role === 'admin' ? <a className="button" href="/family">Family</a> : null}
          <a className="button" href="/settings">Settings</a>
          {actor.role === 'admin' ? <a className="button" href="/admin">Admin</a> : null}
          <form action="/api/auth/logout" method="post">
            <button type="submit">Sign out</button>
          </form>
        </div>
      </div>
      <nav className="row" aria-label="People">
        {people.map((p) => (
          <a key={p.id} className={`button${p.id === personId ? ' primary' : ''}`} href={`/week?${new URLSearchParams({ person: p.id, week: weekId })}`}>
            {p.name}
          </a>
        ))}
      </nav>

      <div className="week">
        <div className="week-head">
          <div />
          {model.days.map((d) => (
            <div key={d.date} style={d.weekend ? { background: '#e8ebf0' } : undefined}>
              {d.short} <span className="muted" style={{ fontWeight: 500 }}>{d.ddmm}</span>
            </div>
          ))}
        </div>
        <div className="week-body" style={{ height: BODY_PX }}>
          <div className="axis">
            {model.hours.map((h) => (
              <span key={h.label} style={{ top: h.frac * BODY_PX + 2 }}>{h.label}</span>
            ))}
          </div>
          {model.days.map((d) => (
            <div key={d.date} className={`day${d.weekend ? ' weekend' : ''}`}>
              {d.blocks.map((b, i) => {
                const height = Math.max((b.endFrac - b.startFrac) * BODY_PX - 2, 16);
                const twoLine = b.twoLine && height >= 30;
                const done = b.itemId ? doneIds.has(b.itemId) : false;
                return (
                  <div
                    key={i}
                    className={`block ${b.kind}${done ? ' done' : ''}`}
                    style={{ top: b.startFrac * BODY_PX + 1, height, ...(b.kind === 'event' ? { background: `color-mix(in srgb, ${b.family ? FAMILY_COLOR : model.person.color} 10%, white)`, ...(b.family ? { borderColor: FAMILY_COLOR } : {}) } : {}) }}
                    title={`${b.timeLabel || b.startLabel} ${b.title}`.trim()}
                  >
                    {twoLine ? (
                      <>
                        <strong>{b.timeLabel}</strong>
                        <span>{b.title}</span>
                      </>
                    ) : (
                      <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {b.startLabel ? <strong>{b.startLabel} </strong> : null}
                        {b.title}
                      </span>
                    )}
                    {b.kind === 'todo' && b.itemId && !done ? (
                      <form action={tick}>
                        <input type="hidden" name="personId" value={personId} />
                        <input type="hidden" name="week" value={weekId} />
                        <input type="hidden" name="itemId" value={b.itemId} />
                        <button type="submit" aria-label={`Done: ${b.title}`} />
                      </form>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ))}
          {model.hours.map((h) => (
            <div key={`l-${h.label}`} className="hourline" style={{ top: h.frac * BODY_PX }} />
          ))}
        </div>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Questions of the day</h2>
        {model.questions.length ? (
          <ol className="list">
            {model.questions.map((qq) => (
              <li key={qq.id}>
                <strong>{qq.label}</strong> · {qq.dayLabel}: {qq.text}
              </li>
            ))}
          </ol>
        ) : (
          <p className="muted">No questions this week.</p>
        )}
      </section>
      <section className="card">
        <h2 style={{ marginTop: 0 }}>Long tasks</h2>
        {model.gantt.length ? (
          <ul className="list">
            {model.gantt.map((g) => (
              <li key={g.id}>
                <strong>{g.title}</strong> · {g.span}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">None.</p>
        )}
      </section>
    </main>
  );
}
