import type { CalEvent, Item, Lesson, LongTask, Question, Template, WeekData } from './types';
import { expandTemplates } from './templates';
import { weekDates } from './week';

/**
 * Sample data matching the approved mockup (Jegor, week 2026-W51).
 * Used by `npm run pdf:sample`, `npm run seed:local` and the tests. Not real family data.
 */

const BELLS: [string, string][] = [
  ['08:00', '08:45'],
  ['08:55', '09:40'],
  ['09:50', '10:35'],
  ['10:55', '11:40'],
  ['11:50', '12:35'],
  ['12:45', '13:30'],
  ['13:40', '14:25'],
];

const PLAN: string[][] = [
  ['Polski', 'Matematyka', 'Angielski', 'WF', 'Przyroda', 'Plastyka'],
  ['Matematyka', 'Polski', 'Historia', 'Informatyka', 'WF'],
  ['Angielski', 'Matematyka', 'Polski', 'Przyroda', 'Muzyka', 'Godz. wych.'],
  ['Polski', 'Matematyka', 'WF', 'Angielski', 'Technika', 'Religia'],
  ['Matematyka', 'Polski', 'Historia', 'Przyroda', 'WF'],
];

export const sampleLessons: Lesson[] = PLAN.flatMap((day, d) =>
  day.map((subject, s) => ({ weekday: d + 1, slot: s + 1, start: BELLS[s][0], end: BELLS[s][1], subject })),
);

export const sampleTemplates: Template[] = [
  { id: 'tpl-bed', title: 'Pościel łóżko', weekdays: [1, 2, 3, 4, 5], start: '07:00', end: '07:15' },
  { id: 'tpl-read', title: 'Czytanie', weekdays: [1, 2, 3, 4, 5, 6, 7], start: '20:00', end: '20:20' },
  { id: 'tpl-table', title: 'Nakryj do stołu', weekdays: [1, 4], start: '18:45', end: '19:00' },
  { id: 'tpl-trash', title: 'Wynieś śmieci', weekdays: [2], start: '18:45', end: '19:00' },
];

export const samplePointValues: Record<string, number> = { 'tpl-bed': 1, 'tpl-read': 1, 'tpl-table': 1, 'tpl-trash': 2 };

const WEEK = '2026-W51';
const D = weekDates(WEEK); // 2026-12-14 … 2026-12-20

export const sampleEvents: CalEvent[] = [
  { id: 'ev1', title: 'Basen', date: D[0], start: '16:00', end: '17:00' },
  { id: 'ev2', title: 'Kółko szachowe', date: D[1], start: '07:30', end: '07:55' },
  { id: 'ev3', title: 'Gitara', date: D[1], start: '17:00', end: '18:00' },
  { id: 'ev4', title: 'Próba jasełek', date: D[2], start: '07:30', end: '07:55' },
  { id: 'ev5', title: 'Basen', date: D[2], start: '16:00', end: '17:00' },
  { id: 'ev6', title: 'Jasełka w szkole', date: D[2], start: '18:00', end: '19:00' },
  { id: 'ev7', title: 'Szachy', date: D[3], start: '17:30', end: '18:30' },
  { id: 'ev8', title: 'Dentysta', date: D[4], start: '15:00', end: '16:00' },
  { id: 'ev9', title: 'Urodziny Kuby', date: D[5], start: '11:00', end: '14:00' },
  { id: 'ev10', title: 'Pieczenie pierników', date: D[6], start: '15:00', end: '17:00' },
];

export const sampleItems: Item[] = [
  { id: 'it1', kind: 'homework', title: 'Mat.: s. 54–55', date: D[0], start: '15:30', end: '16:00', due: D[1], done: false },
  { id: 'it2', kind: 'homework', title: 'Ang.: słówka', date: D[1], start: '15:00', end: '15:20', due: D[2], done: false },
  { id: 'it3', kind: 'homework', title: 'Pol.: lektura', date: D[2], start: '14:45', end: '15:30', due: D[3], done: false },
  { id: 'it4', kind: 'duty', title: 'Podlej kwiaty', date: D[2], start: '17:15', end: '17:30', done: false },
  { id: 'it5', kind: 'homework', title: 'Przyroda: projekt', date: D[3], start: '15:00', end: '16:00', due: D[4], done: false },
  { id: 'it6', kind: 'task', title: 'Kup prezent', date: D[4], start: '16:30', end: '17:00', due: D[4], done: false },
  { id: 'it7', kind: 'duty', title: 'Wynieś śmieci', date: D[4], start: '18:00', end: '18:15', done: false },
  { id: 'it8', kind: 'duty', title: 'Posprzątaj pokój', date: D[5], start: '09:00', end: '10:00', done: false },
  { id: 'it9', kind: 'duty', title: 'Podlej kwiaty', date: D[5], start: '10:15', end: '10:30', done: false },
  { id: 'it10', kind: 'task', title: 'Kartka dla babci', date: D[5], start: '16:00', end: '17:00', due: D[6], done: false },
  { id: 'it11', kind: 'task', title: 'Spakuj plecak', date: D[6], start: '18:00', end: '18:20', done: false },
];

export const sampleQuestions: Question[] = [
  { id: 'q1', date: D[0], text: 'Zapytaj panią od matematyki o zad. 4 ze s. 55.' },
  { id: 'q2', date: D[1], text: 'Dowiedz się, o której jest próba jasełek.' },
  { id: 'q3', date: D[2], text: 'Zapytaj, do kiedy oddać projekt o ptakach.' },
  { id: 'q4', date: D[3], text: 'Sprawdź, kiedy zaczyna się przerwa świąteczna.' },
  { id: 'q5', date: D[4], text: 'Zapytaj Kubę, co chciałby na urodziny.' },
];

export const sampleLongTasks: LongTask[] = [
  { id: 'lt1', title: 'Przygotuj prezent dla babci', startDate: '2026-12-10', dueDate: '2026-12-23', done: false },
  { id: 'lt2', title: 'Przeczytaj „Dzieci z Bullerbyn”', startDate: '2026-12-15', dueDate: '2026-12-27', done: false },
  { id: 'lt3', title: 'Naucz się roli do jasełek', startDate: '2026-12-14', dueDate: '2026-12-16', done: false },
];

export function sampleWeek(): WeekData {
  return {
    person: { id: 'sample-jegor', name: 'Jegor', color: '#1d4ed8' },
    weekId: WEEK,
    dates: D,
    lessons: sampleLessons,
    events: sampleEvents,
    items: [...expandTemplates(sampleTemplates, D, []), ...sampleItems],
    questions: sampleQuestions,
    longTasks: sampleLongTasks,
  };
}
