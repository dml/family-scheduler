import type { CalEvent, EventInput } from './types';
import { addDays } from './week';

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
