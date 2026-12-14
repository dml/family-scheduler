import type { HHMM, ISODate } from './types';

export const DAY_SHORT = ['Pon', 'Wt', 'Śr', 'Czw', 'Pt', 'Sob', 'Nd'];
export const DAY_LONG = ['Poniedziałek', 'Wtorek', 'Środa', 'Czwartek', 'Piątek', 'Sobota', 'Niedziela'];
const MONTH_GENITIVE = ['stycznia', 'lutego', 'marca', 'kwietnia', 'maja', 'czerwca', 'lipca', 'sierpnia', 'września', 'października', 'listopada', 'grudnia'];

/** The web app is English; the printed sheet stays Polish. */
export type Lang = 'pl' | 'en';
export const DAYS: Record<Lang, { short: string[]; long: string[] }> = {
  pl: { short: DAY_SHORT, long: DAY_LONG },
  en: { short: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], long: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'] },
};
const MONTHS: Record<Lang, string[]> = {
  pl: MONTH_GENITIVE,
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'],
};

function toUTC(date: ISODate): Date {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

function fromUTC(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function addDays(date: ISODate, days: number): ISODate {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUTC(d);
}

/** 0 = Monday … 6 = Sunday. */
export function weekdayIndex(date: ISODate): number {
  return (toUTC(date).getUTCDay() + 6) % 7;
}

/** ISO-8601 week id, e.g. '2026-W51'. */
export function weekIdOf(date: ISODate): string {
  const d = toUTC(date);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + 3); // Thursday decides the ISO year
  const year = d.getUTCFullYear();
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const days = (d.getTime() - jan4.getTime()) / 86_400_000;
  const week = 1 + Math.round((days - 3 + ((jan4.getUTCDay() + 6) % 7)) / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** Monday … Sunday of an ISO week id. */
export function weekDates(weekId: string): ISODate[] {
  const m = /^(\d{4})-W(\d{2})$/.exec(weekId);
  if (!m) throw new Error(`Bad week id: ${weekId}`);
  const year = Number(m[1]);
  const week = Number(m[2]);
  const jan4 = new Date(Date.UTC(year, 0, 4));
  const monday = new Date(jan4);
  monday.setUTCDate(jan4.getUTCDate() - ((jan4.getUTCDay() + 6) % 7) + (week - 1) * 7);
  return Array.from({ length: 7 }, (_, i) => addDays(fromUTC(monday), i));
}

export function shiftWeek(weekId: string, delta: number): string {
  return weekIdOf(addDays(weekDates(weekId)[0], delta * 7));
}

/** Today's date in a timezone, e.g. todayIn('Europe/Warsaw'). */
export function todayIn(timeZone: string, now = new Date()): ISODate {
  return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
}

/** Converts an instant (e.g. an RFC 3339 dateTime from Google) to date and time in a timezone. */
export function localDateTime(instant: string | Date, timeZone: string): { date: ISODate; time: HHMM } {
  const d = typeof instant === 'string' ? new Date(instant) : instant;
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
      .formatToParts(d)
      .map((p) => [p.type, p.value]),
  );
  return { date: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
}

export function ddmm(date: ISODate): string {
  return `${date.slice(8, 10)}.${date.slice(5, 7)}`;
}

/** "14–20 grudnia 2026", or "28 grudnia 2026 – 3 stycznia 2027" across months and years ('en': "14–20 December 2026"). */
export function weekRangeLabel(dates: ISODate[], lang: Lang = 'pl'): string {
  const a = toUTC(dates[0]);
  const b = toUTC(dates[dates.length - 1]);
  const day = (d: Date) => d.getUTCDate();
  const mon = (d: Date) => MONTHS[lang][d.getUTCMonth()];
  if (a.getUTCFullYear() !== b.getUTCFullYear()) {
    return `${day(a)} ${mon(a)} ${a.getUTCFullYear()} – ${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
  }
  if (a.getUTCMonth() !== b.getUTCMonth()) return `${day(a)} ${mon(a)} – ${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
  return `${day(a)}–${day(b)} ${mon(b)} ${b.getUTCFullYear()}`;
}

export function weekNumber(weekId: string): number {
  return Number(weekId.slice(6));
}

export function toMinutes(t: HHMM): number {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
}

export function fromMinutes(min: number): HHMM {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${h}:${String(m).padStart(2, '0')}`;
}

/** Drops a leading zero for display: '07:00' → '7:00'. */
export function displayTime(t: HHMM): string {
  return fromMinutes(toMinutes(t));
}
