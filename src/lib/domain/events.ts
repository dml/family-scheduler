import type { CalEvent, EventInput } from './types';
import { addDays, weekdayIndex } from './week';

/** Signs every event the app writes, so it can be told apart from hand-made ones (also searchable in Google Calendar). */
export const SIGNATURE = '#raccoons';

const pad = (t: string) => t.padStart(5, '0'); // '7:00' → '07:00', so keys compare as strings

/** [start, end) as sortable 'YYYY-MM-DDTHH:MM' keys; all-day events cover whole days (endDate inclusive). */
export function eventRange(e: EventInput): [string, string] {
  if (e.allDay || !e.start) return [`${e.date}T00:00`, `${addDays(e.endDate ?? e.date, 1)}T00:00`];
  return [`${e.date}T${pad(e.start)}`, `${e.date}T${pad(e.end ?? e.start)}`];
}

/** True when the two events share time; touching edges (one ends 10:00, next starts 10:00) don't count. */
export function overlaps(a: EventInput, b: EventInput): boolean {
  const [as, ae] = eventRange(a);
  const [bs, be] = eventRange(b);
  return as < be && bs < ae;
}

/** Drops events whose uid is already present in `keep` (a guest's copy of a family event). */
export function withoutCopies(events: CalEvent[], keep: CalEvent[]): CalEvent[] {
  const uids = new Set(keep.map((e) => e.uid).filter(Boolean));
  return events.filter((e) => !e.uid || !uids.has(e.uid));
}

/** A weekly series as dated single events from `date` to `repeat.until` (no repeat → just `e`). */
export function occurrences(e: EventInput): EventInput[] {
  if (!e.repeat) return [e];
  const { weekdays, until } = e.repeat;
  if (!weekdays.length) throw new Error('repeat.weekdays is empty');
  if (until < e.date || until > addDays(e.date, 366)) throw new Error('repeat.until must be within a year after date');
  const span = e.endDate ? daysBetween(e.date, e.endDate) : 0;
  const out: EventInput[] = [];
  for (let d = e.date; d <= until; d = addDays(d, 1)) {
    if (weekdays.includes(weekdayIndex(d) + 1)) out.push({ ...e, date: d, endDate: e.endDate ? addDays(d, span) : undefined, repeat: undefined });
  }
  if (!out.length) throw new Error('No repeat weekday falls between date and repeat.until');
  return out;
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}
