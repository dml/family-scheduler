import type { CalEvent, HHMM, ISODate, Item, ItemKind, Lesson, LongTask, Question, Template } from '../domain/types';

/**
 * One person's own data: their calendars and their "Family Scheduler – <name>" task sheet.
 * Production reads Google (googlePersonal.ts); development uses JSON files (localPersonal.ts).
 * Callers must check permissions first (see services/permissions.ts).
 */
export interface PersonalWeekRaw {
  lessons: Lesson[];
  templates: Template[];
  items: Item[]; // saved items only; template instances are expanded by the week service
  questions: Question[];
  longTasks: LongTask[];
  events: CalEvent[];
}

export interface NewItem {
  kind: ItemKind;
  title: string;
  date: ISODate;
  start?: HHMM;
  end?: HHMM;
  due?: ISODate;
  templateId?: string;
}

export interface PersonalDataSource {
  /** Creates the person's task sheet if they have none yet; returns its id (or a local path). */
  ensureTaskSheet(userId: string, name: string): Promise<string>;
  readWeek(userId: string, dates: ISODate[]): Promise<PersonalWeekRaw>;

  addItem(userId: string, item: NewItem): Promise<Item>;
  /** Upserts by id (template instances get saved the first time they are ticked). */
  saveItem(userId: string, item: Item): Promise<Item>;

  addTemplate(userId: string, t: Omit<Template, 'id'>): Promise<Template>;
  setTimetable(userId: string, lessons: Lesson[]): Promise<void>;

  addQuestion(userId: string, q: Omit<Question, 'id'>): Promise<Question>;
  saveQuestion(userId: string, q: Question): Promise<Question>;

  addLongTask(userId: string, t: Omit<LongTask, 'id' | 'done'>): Promise<LongTask>;
  saveLongTask(userId: string, t: LongTask): Promise<LongTask>;

  /** Adds an event to the person's chosen write calendar. */
  addEvent(userId: string, e: Omit<CalEvent, 'id' | 'calendarId'>): Promise<CalEvent>;
  /** Lists the person's calendars (for the "pick your calendars" step). */
  listCalendars(userId: string): Promise<{ id: string; name: string; primary?: boolean }[]>;
}
