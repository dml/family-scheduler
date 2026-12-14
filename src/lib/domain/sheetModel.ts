import type { CalEvent, ISODate, Item, LongTask, Question, WeekData } from './types';
import { DAYS, ddmm, displayTime, fromMinutes, type Lang, toMinutes, weekNumber, weekRangeLabel } from './week';

/**
 * Unit-free model of the printed weekly sheet (and the week view in the app).
 * Positions are fractions 0..1 of the calendar's time range, so the PDF (points) and
 * the web view (px) scale them to their own heights. See docs/SPEC.md § Weekly sheet.
 */

export type BlockKind = 'lesson' | 'event' | 'todo';

/** Neutral colour for family-calendar events, so they stand apart from the person's own events. */
export const FAMILY_COLOR = '#64748b';

export interface SheetBlock {
  kind: BlockKind;
  title: string;
  /** '16:00–17:00' for two-line blocks, '16:00' for short one-line blocks, '' for lessons. */
  timeLabel: string;
  /** Start time only ('16:00'), for blocks too short for two lines; '' for lessons. */
  startLabel: string;
  startFrac: number;
  endFrac: number;
  durationMin: number;
  twoLine: boolean;
  /** True when the item started or ended outside the calendar's time range and was clamped. */
  clipped: boolean;
  itemId?: string;
  /** From the shared family calendar: drawn in FAMILY_COLOR instead of the person's accent. */
  family?: boolean;
}

export interface SheetDay {
  date: ISODate;
  short: string;
  long: string;
  ddmm: string;
  weekend: boolean;
  blocks: SheetBlock[];
  questions: { label: string; text: string; id: string }[];
}

export interface GanttRow {
  id: string;
  title: string;
  span: string; // 'od 10.12 do 23.12'
  fromCol: number; // 0 = Monday
  toCol: number; // inclusive, 6 = Sunday
  continuesBefore: boolean;
  continuesAfter: boolean;
  family?: boolean;
}

export interface SheetModel {
  person: WeekData['person'];
  title: string; // 'Tydzień 51 · 14–20 grudnia 2026'
  range: { start: string; end: string; minutes: number };
  hours: { label: string; frac: number }[];
  days: SheetDay[];
  gantt: GanttRow[];
  ganttOverflow: number;
  questions: { label: string; dayLabel: string; text: string; id: string }[];
}

export interface SheetOptions {
  start?: string; // '07:00'
  end?: string; // '20:30'
  maxLongTasks?: number;
  /** Blocks at least this long get a second line with start–end time. */
  twoLineMinMinutes?: number;
  /** Label language: the printed sheet is Polish, the web app English. */
  lang?: Lang;
}

const DEFAULTS: Required<SheetOptions> = { start: '07:00', end: '20:30', maxLongTasks: 4, twoLineMinMinutes: 45, lang: 'pl' };

export function buildSheetModel(week: WeekData, options: SheetOptions = {}): SheetModel {
  const opt = { ...DEFAULTS, ...options };
  const rangeStart = toMinutes(opt.start);
  const rangeEnd = toMinutes(opt.end);
  const span = rangeEnd - rangeStart;

  const makeBlock = (kind: BlockKind, title: string, start: string, end: string | undefined, itemId?: string): SheetBlock => {
    const s = toMinutes(start);
    const e = end ? Math.max(toMinutes(end), s + 5) : s + 15; // items without an end get 15 minutes
    const cs = Math.min(Math.max(s, rangeStart), rangeEnd - 5);
    const ce = Math.min(Math.max(e, cs + 5), rangeEnd);
    const durationMin = e - s;
    const twoLine = kind !== 'lesson' && durationMin >= opt.twoLineMinMinutes;
    const range = `${displayTime(start)}–${end ? displayTime(end) : fromMinutes(e)}`;
    return {
      kind,
      title,
      timeLabel: kind === 'lesson' ? '' : twoLine ? range : displayTime(start),
      startLabel: kind === 'lesson' ? '' : displayTime(start),
      startFrac: (cs - rangeStart) / span,
      endFrac: (ce - rangeStart) / span,
      durationMin,
      twoLine,
      clipped: s < rangeStart || e > rangeEnd,
      itemId,
    };
  };

  const questionsSorted = [...week.questions].sort((a, b) => a.date.localeCompare(b.date));
  const qLabel = new Map<string, string>(questionsSorted.map((q, i) => [q.id, `P${i + 1}`]));

  const days: SheetDay[] = week.dates.map((date, i) => {
    const weekday = i + 1;
    const blocks: SheetBlock[] = [];
    for (const l of week.lessons.filter((l) => l.weekday === weekday)) blocks.push(makeBlock('lesson', l.subject, l.start, l.end));
    for (const ev of timedEventsOn(week.events, date)) blocks.push({ ...makeBlock('event', ev.title, ev.start!, ev.end), family: ev.family });
    for (const it of itemsOn(week.items, date)) blocks.push(makeBlock('todo', it.title, it.start!, it.end, it.id));
    blocks.sort((a, b) => a.startFrac - b.startFrac);
    return {
      date,
      short: DAYS[opt.lang].short[i],
      long: DAYS[opt.lang].long[i],
      ddmm: ddmm(date),
      weekend: i >= 5,
      blocks,
      questions: questionsSorted.filter((q) => q.date === date).map((q) => ({ id: q.id, label: qLabel.get(q.id)!, text: q.text })),
    };
  });

  const hours: SheetModel['hours'] = [];
  for (let m = Math.ceil(rangeStart / 60) * 60; m <= rangeEnd - 30; m += 60) {
    hours.push({ label: fromMinutes(m), frac: (m - rangeStart) / span });
  }

  const { rows, overflow } = buildGantt(week, opt.maxLongTasks, opt.lang);

  return {
    person: week.person,
    title: `${opt.lang === 'en' ? 'Week' : 'Tydzień'} ${weekNumber(week.weekId)} · ${weekRangeLabel(week.dates, opt.lang)}`,
    range: { start: opt.start, end: opt.end, minutes: span },
    hours,
    days,
    gantt: rows,
    ganttOverflow: overflow,
    questions: questionsSorted.map((q) => {
      const idx = week.dates.indexOf(q.date);
      return { id: q.id, label: qLabel.get(q.id)!, dayLabel: idx >= 0 ? `${DAYS[opt.lang].long[idx]} ${ddmm(q.date)}` : ddmm(q.date), text: q.text };
    }),
  };
}

function timedEventsOn(events: CalEvent[], date: ISODate): CalEvent[] {
  return events.filter((e) => !e.allDay && e.date === date && e.start);
}

/** Items with a time go into the calendar; undated-time items are skipped here (shown in the app list). */
function itemsOn(items: Item[], date: ISODate): Item[] {
  return items.filter((it) => it.date === date && it.start);
}

/** Long tasks plus all-day / multi-day calendar events that overlap the week, nearest due date first. */
function buildGantt(week: WeekData, max: number, lang: Lang): { rows: GanttRow[]; overflow: number } {
  const monday = week.dates[0];
  const sunday = week.dates[6];
  const fromTasks: (LongTask & { source: 'task'; family?: boolean })[] = week.longTasks.filter((t) => !t.done).map((t) => ({ ...t, source: 'task' }));
  const fromEvents = week.events
    .filter((e) => e.allDay)
    .map((e) => ({ id: e.id, title: e.title, startDate: e.date, dueDate: e.endDate ?? e.date, done: false, source: 'task' as const, family: e.family }));
  const overlapping = [...fromTasks, ...fromEvents]
    .filter((t) => t.startDate <= sunday && t.dueDate >= monday)
    .sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  const rows = overlapping.slice(0, max).map((t) => {
    const from = t.startDate < monday ? 0 : week.dates.indexOf(t.startDate);
    const to = t.dueDate > sunday ? 6 : week.dates.indexOf(t.dueDate);
    return {
      id: t.id,
      title: t.title,
      span: t.startDate === t.dueDate ? ddmm(t.startDate) : lang === 'en' ? `${ddmm(t.startDate)} to ${ddmm(t.dueDate)}` : `od ${ddmm(t.startDate)} do ${ddmm(t.dueDate)}`,
      fromCol: from,
      toCol: to,
      continuesBefore: t.startDate < monday,
      continuesAfter: t.dueDate > sunday,
      family: t.family,
    };
  });
  return { rows, overflow: Math.max(0, overlapping.length - max) };
}

/** Page 2 holds 5 question boxes plus a notes box; more questions continue on extra answer pages. */
export function chunkQuestions<T>(questions: T[], perPage = 5): T[][] {
  if (questions.length === 0) return [[]];
  const pages: T[][] = [];
  for (let i = 0; i < questions.length; i += perPage) pages.push(questions.slice(i, i + perPage));
  return pages;
}

export type { Question };
