import type { CalEvent, EventInput, HHMM, ISODate, Item, ItemKind, Lesson, LongTask, Question, Template } from '../domain/types';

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
  /** Adds an event to the person's chosen calendar; guests (if any) get a Google invitation. */
  addEvent(userId: string, e: EventInput, attendeeEmails?: string[]): Promise<CalEvent>;

  /** Events from all the person's shown calendars between two dates (inclusive), declined invitations left out. */
  readEvents(userId: string, from: ISODate, to: ISODate): Promise<CalEvent[]>;
  /** Events of one calendar the person can reach (e.g. the family calendar via its owner), with guests' emails. */
  listEvents(userId: string, calendarId: string, from: ISODate, to: ISODate): Promise<CalEvent[]>;
  getEvent(userId: string, calendarId: string, eventId: string): Promise<CalEvent | undefined>;
  /** Creates (no eventId) or replaces an event with these guests; Google sends them the invitation or update. */
  writeEvent(userId: string, calendarId: string, e: EventInput, attendeeEmails: string[], eventId?: string): Promise<CalEvent>;
  deleteEvent(userId: string, calendarId: string, eventId: string): Promise<void>;
  /** Adds guests to an event the person organizes (a whole series when given one occurrence); only the guest list changes. */
  shareEvent(userId: string, calendarId: string, eventId: string, emails: string[]): Promise<CalEvent>;
  /** Removes one guest from an event (a whole series for an occurrence) without notifying anyone; Google drops their copy. */
  removeGuest(userId: string, calendarId: string, eventId: string, email: string): Promise<void>;
  /** Moves an event (whole series for an occurrence) to another calendar, possibly another person's, and adds these guests. */
  moveEvent(from: { userId: string; calendarId: string }, eventId: string, to: { userId: string; calendarId: string }, emails: string[]): Promise<CalEvent>;
  /** Lists the person's calendars (for the "pick your calendars" step). */
  listCalendars(userId: string): Promise<{ id: string; name: string; primary?: boolean }[]>;
}
