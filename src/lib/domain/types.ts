/** Dates are 'YYYY-MM-DD' and times are 'HH:MM' (24h), always in the family's timezone (APP_TIMEZONE). */
export type ISODate = string;
export type HHMM = string;

/** One lesson slot of the school timetable. weekday: 1 = Monday … 7 = Sunday. */
export interface Lesson {
  weekday: number;
  slot: number;
  start: HHMM;
  end: HHMM;
  subject: string;
}

/** An event from one of the person's Google calendars (or the local store in development). */
export interface CalEvent {
  id: string;
  title: string;
  date: ISODate;
  start?: HHMM;
  end?: HHMM;
  /** All-day or multi-day events have no times; endDate is inclusive. */
  allDay?: boolean;
  endDate?: ISODate;
  calendarId?: string;
  /** iCalUID: the same for an event and its copies on guests' calendars. */
  uid?: string;
  /** Guests' emails as the calendar reports them (data source); mapped to user ids by the week service. */
  attendeeEmails?: string[];
  attendeeIds?: string[];
  /** True for events from the shared family calendar. */
  family?: boolean;
  /** Weekly series when writing (weekdays 1 = Mon … 7 = Sun, until inclusive); read back as separate occurrences. */
  repeat?: { weekdays: number[]; until: ISODate };
  /** True when this app wrote the event (signed with SIGNATURE); hand-made events have none. */
  managed?: boolean;
}

/** What the app writes to a calendar: an event without the ids the calendar assigns. */
export type EventInput = Pick<CalEvent, 'title' | 'date' | 'start' | 'end' | 'allDay' | 'endDate' | 'repeat'>;

/** A recurring duty, e.g. "Pościel łóżko" Mon–Fri 7:00–7:15. Points live in the system sheet, not here. */
export interface Template {
  id: string;
  title: string;
  weekdays: number[];
  start: HHMM;
  end: HHMM;
}

export type ItemKind = 'duty' | 'homework' | 'task';

/** Something to do on a given day: a duty instance, planned homework or a one-off weekly task. */
export interface Item {
  id: string;
  kind: ItemKind;
  title: string;
  date: ISODate;
  start?: HHMM;
  end?: HHMM;
  due?: ISODate;
  templateId?: string;
  done: boolean;
  doneBy?: string;
  doneAt?: string;
}

/** A question the kid finds the answer to during the day (printed on page 1, answered on page 2). */
export interface Question {
  id: string;
  date: ISODate;
  text: string;
  answer?: string;
  answeredBy?: string;
}

/** A task spanning several days or weeks, shown in the Gantt block. dueDate is inclusive. */
export interface LongTask {
  id: string;
  title: string;
  startDate: ISODate;
  dueDate: ISODate;
  done: boolean;
}

export interface PersonRef {
  id: string;
  name: string;
  color: string;
}

/** Everything needed to show or print one person's week. */
export interface WeekData {
  person: PersonRef;
  weekId: string; // e.g. 2026-W51
  dates: ISODate[]; // Monday … Sunday
  lessons: Lesson[];
  events: CalEvent[];
  items: Item[];
  questions: Question[];
  longTasks: LongTask[];
}
