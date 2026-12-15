import type { NewItem, PersonalDataSource } from '../data/personal';
import { expandTemplates } from '../domain/templates';
import { occurrences, overlaps, withoutCopies } from '../domain/events';
import type { CalEvent, EventInput, ISODate, Item, Lesson, LongTask, Question, Template, WeekData } from '../domain/types';
import { weekDates } from '../domain/week';
import type { Repo, User } from '../system/repo';
import { assert, canEdit, canView, isAdmin } from './permissions';

const FAMILY_KEY = 'family:calendar';
const FAMILY_ADMIN_ONLY = 'Only a parent can plan family events';
const CONTACTS_KEY = 'contacts';
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export interface FamilyCalendar {
  ownerId: string;
  calendarId: string;
}
/** Someone events can be shared with: a manual contact, or a family member's Google sign-in email. */
export interface Contact {
  name: string;
  email: string;
  family?: boolean;
}
export interface Conflict extends EventInput {
  personId: string;
  name: string;
}
/** An event on a person's own calendar that repeats a family event. */
export interface Duplicate {
  title: string;
  date: ISODate;
  start?: string;
  end?: string;
  calendarId: string;
  eventId: string;
  /** copy: their guest copy of the family event; same: a separate event with the same title and time. */
  kind: 'copy' | 'same';
  familyEventId: string;
}
export interface ConflictCheck {
  conflicts: Conflict[];
  unchecked: string[];
}
/**
 * Either the written event, or (nothing written) the conflicts to show before trying again with `force`.
 * `skipped`: family members left out as guests because they have no Google account yet.
 */
export type WriteResult = ({ event: CalEvent } | ConflictCheck) & { skipped?: string[] };

/**
 * Business rules on top of the data sources. Every method takes the acting user first and
 * checks permissions, so the web routes and the MCP tools share one implementation.
 */
export class WeekService {
  constructor(
    private repo: Repo,
    private personal: PersonalDataSource,
  ) {}

  private async target(actor: User, targetId: string, mode: 'view' | 'edit'): Promise<User> {
    const target = await this.repo.getUser(targetId);
    if (!target) throw new Error(`Unknown person: ${targetId}`);
    assert(mode === 'view' ? canView(actor, target) : canEdit(actor, target));
    return target;
  }

  async getWeek(actor: User, targetId: string, weekId: string): Promise<WeekData> {
    const target = await this.target(actor, targetId, 'view');
    const dates = weekDates(weekId);
    const [raw, family] = await Promise.all([this.personal.readWeek(target.id, dates), this.familyEvents(dates[0], dates[6])]);
    const items = [...expandTemplates(raw.templates, dates, raw.items), ...raw.items.filter((i) => !i.id.startsWith('tpl:'))];
    const mine = await this.familyOf(target.id, family);
    return {
      person: { id: target.id, name: target.name, color: target.color },
      weekId,
      dates,
      lessons: raw.lessons,
      events: [...this.ownOnly(raw.events, family, mine), ...mine],
      items,
      questions: raw.questions,
      longTasks: raw.longTasks,
    };
  }

  /** Marks an item done. Points count at once (admins can undo). Template instances are saved on first tick. */
  async completeItem(actor: User, targetId: string, weekId: string, itemId: string): Promise<{ item: Item; points: number }> {
    const target = await this.target(actor, targetId, 'edit');
    const week = await this.getWeek(actor, targetId, weekId);
    const item = week.items.find((i) => i.id === itemId);
    if (!item) throw new Error(`Item ${itemId} not found in ${weekId}`);
    if (item.done) return { item, points: 0 };
    const saved = await this.personal.saveItem(target.id, { ...item, done: true, doneBy: actor.id, doneAt: new Date().toISOString() });
    const points = await this.repo.pointValue(item.templateId ?? item.id);
    if (points && target.role === 'kid') {
      await this.repo.addPoints({ userId: target.id, delta: points, reason: `Done: ${item.title}`, by: actor.id, itemRef: item.id });
    }
    return { item: saved, points };
  }

  /** Admin only: reverses a tick and its points with a negative ledger entry. */
  async undoTick(actor: User, targetId: string, weekId: string, itemId: string): Promise<Item> {
    assert(isAdmin(actor), 'Only a parent can undo a tick');
    const target = await this.target(actor, targetId, 'edit');
    const week = await this.getWeek(actor, targetId, weekId);
    const item = week.items.find((i) => i.id === itemId);
    if (!item?.done) throw new Error('Item is not done');
    const saved = await this.personal.saveItem(target.id, { ...item, done: false, doneBy: undefined, doneAt: undefined });
    const earned = (await this.repo.listPoints(target.id)).filter((p) => p.itemRef === itemId).reduce((s, p) => s + p.delta, 0);
    if (earned > 0) await this.repo.addPoints({ userId: target.id, delta: -earned, reason: `Undone: ${item.title}`, by: actor.id, itemRef: itemId });
    return saved;
  }

  /** Admins add items directly; kids' additions become suggestions for an admin to approve. */
  async addItem(actor: User, targetId: string, item: NewItem, points?: number): Promise<{ item?: Item; suggestionId?: string }> {
    const target = await this.target(actor, targetId, 'edit');
    if (!isAdmin(actor)) {
      const a = await this.repo.addApproval({ kind: 'todo_suggestion', userId: target.id, payload: { ...item } });
      return { suggestionId: a.id };
    }
    const created = await this.personal.addItem(target.id, item);
    if (points) await this.repo.setConfig(`points:${created.id}`, points);
    return { item: created };
  }

  async approveSuggestion(actor: User, approvalId: string, approve: boolean, points?: number) {
    assert(isAdmin(actor));
    const approval = (await this.repo.listApprovals('pending')).find((a) => a.id === approvalId);
    if (!approval) throw new Error('Suggestion not found or already decided');
    await this.repo.decideApproval(approvalId, approve ? 'approved' : 'rejected', actor.id);
    if (approve && approval.kind === 'todo_suggestion') {
      const created = await this.personal.addItem(approval.userId, approval.payload as unknown as NewItem);
      if (points) await this.repo.setConfig(`points:${created.id}`, points);
      return created;
    }
    return undefined;
  }

  async addRecurringDuty(actor: User, targetId: string, t: Omit<Template, 'id'>, points?: number): Promise<Template> {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    const created = await this.personal.addTemplate(target.id, t);
    if (points) await this.repo.setConfig(`points:${created.id}`, points);
    return created;
  }

  async setTimetable(actor: User, targetId: string, lessons: Lesson[]): Promise<void> {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    await this.personal.setTimetable(target.id, lessons);
  }

  async addQuestion(actor: User, targetId: string, date: ISODate, text: string): Promise<Question> {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    return this.personal.addQuestion(target.id, { date, text });
  }

  async answerQuestion(actor: User, targetId: string, weekId: string, questionId: string, answer: string, answeredBy?: string): Promise<Question> {
    const target = await this.target(actor, targetId, 'edit');
    const q = (await this.getWeek(actor, targetId, weekId)).questions.find((x) => x.id === questionId);
    if (!q) throw new Error('Question not found');
    return this.personal.saveQuestion(target.id, { ...q, answer, answeredBy });
  }

  async addLongTask(actor: User, targetId: string, t: Omit<LongTask, 'id' | 'done'>): Promise<LongTask> {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    return this.personal.addLongTask(target.id, t);
  }

  /**
   * Kids' events go straight onto their calendar (admins can delete them in Google Calendar).
   * When the person is already busy, nothing is written and the conflicts come back; `force` writes anyway.
   */
  async addEvent(actor: User, targetId: string, e: EventInput, force = false, shareWith: string[] = []): Promise<WriteResult> {
    const target = await this.target(actor, targetId, 'edit');
    const guests = shareWith.length ? await this.resolveGuests(actor, shareWith) : { emails: [], userIds: [] };
    const extra = guests.skipped ? { skipped: guests.skipped } : {};
    if (!force) {
      const check = await this.checkConflicts(actor, [...new Set([target.id, ...guests.userIds])], e);
      if (check.conflicts.length) return { ...check, ...extra };
    }
    return { event: await this.personal.addEvent(target.id, e, guests.emails), ...extra };
  }

  /** Events on the person's own shown calendars (not the family calendar) between two dates, inclusive. */
  async listEvents(actor: User, targetId: string, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    const target = await this.target(actor, targetId, 'view');
    return this.personal.readEvents(target.id, from, to);
  }

  /** Deletes one event (or one occurrence of a series) from the person's own calendar. Family events: deleteFamilyEvent. */
  async deleteEvent(actor: User, targetId: string, calendarId: string, eventId: string): Promise<void> {
    const target = await this.target(actor, targetId, 'edit');
    if (calendarId === (await this.familyCalendar())?.calendarId) throw new Error('This is a family event — use delete_family_event');
    await this.personal.deleteEvent(target.id, calendarId, eventId);
  }

  /** Adds contacts (by name) as guests to an event on the person's own calendar. */
  async shareEvent(actor: User, targetId: string, calendarId: string, eventId: string, names: string[]): Promise<{ event: CalEvent; skipped?: string[] }> {
    const target = await this.target(actor, targetId, 'edit');
    if (calendarId === (await this.familyCalendar())?.calendarId) throw new Error('Family events are already shared with everyone');
    const { emails, skipped } = await this.resolveGuests(actor, names);
    const event = await this.personal.shareEvent(target.id, calendarId, eventId, emails);
    return skipped ? { event, skipped } : { event };
  }

  // ---- contacts -------------------------------------------------------------
  // Name → email for sharing. Family members are included automatically with their Google sign-in email.

  /** Admin only: manual contacts plus family members (a manual row with the same name wins). */
  async listContacts(actor: User): Promise<Contact[]> {
    assert(isAdmin(actor));
    const manual = (await this.repo.getConfig<Record<string, string>>(CONTACTS_KEY)) ?? {};
    const out: Contact[] = Object.entries(manual).map(([name, email]) => ({ name, email }));
    const taken = new Set(out.map((c) => c.name.toLowerCase()));
    const links = new Map((await this.repo.listGoogleLinks()).map((l) => [l.userId, l.googleEmail]));
    for (const u of await this.repo.listUsers()) {
      const email = links.get(u.id);
      if (email && !taken.has(u.name.toLowerCase())) out.push({ name: u.name, email, family: true });
    }
    return out.sort((a, b) => a.name.localeCompare(b.name));
  }

  async setContact(actor: User, name: string, email: string): Promise<void> {
    assert(isAdmin(actor));
    name = name.trim();
    email = email.trim();
    if (!name) throw new Error('Name is required');
    if (!EMAIL.test(email)) throw new Error(`Not an email address: ${email}`);
    const manual = (await this.repo.getConfig<Record<string, string>>(CONTACTS_KEY)) ?? {};
    const same = Object.keys(manual).find((k) => k.toLowerCase() === name.toLowerCase());
    if (same) delete manual[same];
    await this.repo.setConfig(CONTACTS_KEY, { ...manual, [name]: email });
  }

  async removeContact(actor: User, name: string): Promise<void> {
    assert(isAdmin(actor));
    const manual = (await this.repo.getConfig<Record<string, string>>(CONTACTS_KEY)) ?? {};
    const same = Object.keys(manual).find((k) => k.toLowerCase() === name.trim().toLowerCase());
    if (!same) throw new Error(`No contact named ${name}`);
    delete manual[same];
    await this.repo.setConfig(CONTACTS_KEY, manual);
  }

  /**
   * Names (or raw emails) → guest emails. Family members without Google go to `skipped`; an unknown name
   * throws so nothing is written and the caller can add the contact first.
   */
  private async resolveGuests(actor: User, names: string[]): Promise<{ emails: string[]; userIds: string[]; skipped?: string[] }> {
    if (!names.length) throw new Error('Choose at least one person');
    const contacts = await this.listContacts(actor);
    const users = await this.repo.listUsers();
    const links = new Map((await this.repo.listGoogleLinks()).map((l) => [l.googleEmail.toLowerCase(), l.userId]));
    const emails: string[] = [];
    const skipped: string[] = [];
    for (const raw of names) {
      const name = raw.trim();
      const email = EMAIL.test(name) ? name : contacts.find((c) => c.name.toLowerCase() === name.toLowerCase())?.email;
      if (email) emails.push(email);
      else if (users.some((u) => u.name.toLowerCase() === name.toLowerCase())) skipped.push(name);
      else throw new Error(`Unknown contact: ${name} — add it with set_contact (or on /admin)`);
    }
    if (!emails.length) throw new Error(`${skipped.join(', ')}: no Google account connected`);
    const unique = [...new Set(emails)];
    const userIds = unique.map((m) => links.get(m.toLowerCase())).filter((id): id is string => !!id);
    return { emails: unique, userIds, ...(skipped.length ? { skipped } : {}) };
  }

  // ---- family calendar ------------------------------------------------------
  // One calendar on an admin's Google account for general family events; every family member with Google is a guest.
  // Google copies the event onto every guest's calendar and keeps the copies in sync.

  async familyCalendar(): Promise<FamilyCalendar | undefined> {
    return this.repo.getConfig<FamilyCalendar>(FAMILY_KEY);
  }

  /** Admin only: uses one of the admin's own calendars as the family calendar. */
  async setFamilyCalendar(actor: User, calendarId: string): Promise<void> {
    assert(isAdmin(actor));
    await this.repo.setConfig(FAMILY_KEY, { ownerId: actor.id, calendarId } satisfies FamilyCalendar);
  }

  /**
   * Each person's own settings: calendars shown, the personal one (new events) and the shared family one.
   * A parent choosing a family calendar also makes it the family calendar the app writes to.
   */
  async saveCalendarSettings(actor: User, s: { readCalendarIds: string[]; writeCalendarId?: string; familyCalendarId?: string }): Promise<void> {
    const mine = new Set((await this.personal.listCalendars(actor.id)).map((c) => c.id));
    const ids = [...s.readCalendarIds, s.writeCalendarId, s.familyCalendarId].filter((id): id is string => !!id);
    if (ids.some((id) => !mine.has(id))) throw new Error('Unknown calendar');
    if (s.familyCalendarId && s.familyCalendarId === s.writeCalendarId) throw new Error('The personal and the family calendar must be different');
    await this.repo.upsertGoogleLink(actor.id, { readCalendarIds: s.readCalendarIds, writeCalendarId: s.writeCalendarId, familyCalendarId: s.familyCalendarId });
    if (isAdmin(actor) && s.familyCalendarId && (await this.familyCalendar())?.calendarId !== s.familyCalendarId) await this.setFamilyCalendar(actor, s.familyCalendarId);
  }

  /** Family events between two dates (inclusive), with guests mapped to user ids. Empty until a family calendar is chosen. */
  private async familyEvents(from: ISODate, to: ISODate): Promise<CalEvent[]> {
    const fam = await this.familyCalendar();
    if (!fam) return [];
    const [events, links] = await Promise.all([this.personal.listEvents(fam.ownerId, fam.calendarId, from, to), this.repo.listGoogleLinks()]);
    const idByEmail = new Map(links.filter((l) => l.googleEmail).map((l) => [l.googleEmail.toLowerCase(), l.userId]));
    return events.map((e) => ({
      ...e,
      family: true,
      attendeeIds: (e.attendeeEmails ?? []).map((m) => idByEmail.get(m.toLowerCase())).filter((id): id is string => !!id),
    }));
  }

  /** The family events a person sees: all of them when they have the family calendar, otherwise those they are a guest of. */
  private async familyOf(personId: string, family: CalEvent[]): Promise<CalEvent[]> {
    const fam = await this.familyCalendar();
    if (fam && (await this.repo.getGoogleLink(personId))?.familyCalendarId === fam.calendarId) return family;
    return family.filter((e) => e.attendeeIds?.includes(personId));
  }

  /** Own events without the family calendar itself (if shown) and without guest copies of family events. */
  private ownOnly(own: CalEvent[], family: CalEvent[], mine: CalEvent[]): CalEvent[] {
    const famIds = new Set(family.map((e) => e.calendarId));
    return withoutCopies(own.filter((e) => !famIds.has(e.calendarId)), [...family, ...mine]);
  }

  /**
   * Events on the person's own calendars that duplicate a family event between two dates: their guest copy
   * (same iCalUID) or a separate event with the same title and time.
   */
  async familyDuplicates(actor: User, targetId: string, from: ISODate, to: ISODate): Promise<Duplicate[]> {
    const target = await this.target(actor, targetId, 'edit');
    const family = await this.familyEvents(from, to);
    const famIds = new Set(family.map((e) => e.calendarId));
    const key = (e: CalEvent) => [e.title.trim().toLowerCase(), e.date, e.allDay ? e.endDate ?? e.date : `${e.start}-${e.end}`].join('|');
    const byUid = new Map(family.filter((e) => e.uid).map((e) => [`${e.uid}|${e.date}`, e]));
    const byKey = new Map(family.map((e) => [key(e), e]));
    const own = (await this.personal.readEvents(target.id, from, to)).filter((e) => !famIds.has(e.calendarId));
    const out: Duplicate[] = [];
    for (const e of own) {
      const copyOf = e.uid ? byUid.get(`${e.uid}|${e.date}`) : undefined;
      const same = copyOf ? undefined : byKey.get(key(e));
      const match = copyOf ?? same;
      if (match) out.push({ title: e.title, date: e.date, start: e.start, end: e.end, calendarId: e.calendarId!, eventId: e.id, kind: copyOf ? 'copy' : 'same', familyEventId: match.id });
    }
    return out;
  }

  /**
   * Removes the duplicates found by familyDuplicates. A guest copy goes by taking the person off the family
   * event's guest list (only when they have the family calendar in Settings, otherwise the copy is how they see it);
   * a separate same event is deleted.
   */
  async removeFamilyDuplicates(actor: User, targetId: string, from: ISODate, to: ISODate): Promise<{ removed: Duplicate[]; kept: Duplicate[] }> {
    assert(isAdmin(actor), FAMILY_ADMIN_ONLY);
    const fam = await this.requireFamilyCalendar();
    const dups = await this.familyDuplicates(actor, targetId, from, to);
    const link = await this.repo.getGoogleLink(targetId);
    const hasFamily = link?.familyCalendarId === fam.calendarId;
    const removed: Duplicate[] = [];
    const kept: Duplicate[] = [];
    const unguested = new Set<string>();
    for (const d of dups) {
      if (d.kind === 'same') {
        await this.personal.deleteEvent(targetId, d.calendarId, d.eventId);
        removed.push(d);
      } else if (hasFamily && link?.googleEmail) {
        // One guest-list change covers every occurrence of a series.
        if (!unguested.has(d.familyEventId)) await this.personal.removeGuest(fam.ownerId, fam.calendarId, d.familyEventId, link.googleEmail);
        unguested.add(d.familyEventId);
        removed.push(d);
      } else kept.push(d);
    }
    return { removed, kept };
  }

  /** Admin only: family events in a date range (all of them, whoever they are for). */
  async listFamilyEvents(actor: User, from: ISODate, to: ISODate): Promise<CalEvent[]> {
    assert(isAdmin(actor));
    return this.familyEvents(from, to);
  }

  /**
   * Who of `personIds` is already busy during `e`: their own shown calendars plus the family events they are a guest of.
   * `unchecked` names people whose calendars could not be read (e.g. Google not connected yet).
   */
  async checkConflicts(actor: User, personIds: string[], e: EventInput, ignoreUid?: string): Promise<ConflictCheck> {
    const occ = occurrences(e);
    const from = occ[0].date;
    const to = occ.map((o) => o.endDate ?? o.date).reduce((a, b) => (a > b ? a : b));
    const family = await this.familyEvents(from, to);
    const out: ConflictCheck = { conflicts: [], unchecked: [] };
    for (const id of personIds) {
      const person = await this.target(actor, id, 'view');
      const mine = await this.familyOf(id, family);
      let own: CalEvent[];
      try {
        own = await this.personal.readEvents(id, from, to);
      } catch {
        out.unchecked.push(person.name);
        own = [];
      }
      for (const ev of [...this.ownOnly(own, family, mine), ...mine]) {
        if ((!ignoreUid || ev.uid !== ignoreUid) && occ.some((o) => overlaps(o, ev))) {
          out.conflicts.push({ personId: id, name: person.name, title: ev.title, date: ev.date, start: ev.start, end: ev.end, allDay: ev.allDay, endDate: ev.endDate });
        }
      }
    }
    return out;
  }

  /** Admin only: adds a family event (every family member is a guest); returns conflicts instead unless `force`. */
  async addFamilyEvent(actor: User, input: EventInput, force = false): Promise<WriteResult> {
    return this.writeFamilyEvent(actor, input, force);
  }

  /** Admin only: replaces a family event (time, title, guests); Google updates every guest's copy. */
  async updateFamilyEvent(actor: User, eventId: string, input: EventInput, force = false): Promise<WriteResult> {
    return this.writeFamilyEvent(actor, input, force, eventId);
  }

  /** Admin only: deletes a family event; Google removes the guests' copies. */
  async deleteFamilyEvent(actor: User, eventId: string): Promise<void> {
    assert(isAdmin(actor), FAMILY_ADMIN_ONLY);
    const fam = await this.requireFamilyCalendar();
    await this.personal.deleteEvent(fam.ownerId, fam.calendarId, eventId);
  }

  private async requireFamilyCalendar(): Promise<FamilyCalendar> {
    const fam = await this.familyCalendar();
    if (!fam) throw new Error('A parent must first choose the family calendar in Settings (/settings)');
    return fam;
  }

  /**
   * Admin only: moves an event (a whole series when given one occurrence) from a person's own calendar
   * onto the family calendar and invites every family member.
   */
  async moveToFamily(actor: User, targetId: string, calendarId: string, eventId: string): Promise<{ event: CalEvent; skipped?: string[] }> {
    assert(isAdmin(actor), FAMILY_ADMIN_ONLY);
    const target = await this.target(actor, targetId, 'edit');
    const fam = await this.requireFamilyCalendar();
    if (calendarId === fam.calendarId) throw new Error('This event is already on the family calendar');
    const { guests, skipped } = await this.familyGuests();
    const event = await this.personal.moveEvent({ userId: target.id, calendarId }, eventId, { userId: fam.ownerId, calendarId: fam.calendarId }, guests.map((g) => g.email));
    return skipped.length ? { event, skipped } : { event };
  }

  /**
   * Who a family event reaches: people who have the family calendar see it directly; the others with Google
   * are invited as guests; people without Google are skipped. `memberIds` = everyone reached (for conflicts).
   */
  private async familyGuests(): Promise<{ guests: { id: string; email: string }[]; memberIds: string[]; skipped: string[] }> {
    const fam = await this.familyCalendar();
    const links = new Map((await this.repo.listGoogleLinks()).map((l) => [l.userId, l]));
    const guests: { id: string; email: string }[] = [];
    const memberIds: string[] = [];
    const skipped: string[] = [];
    for (const u of await this.repo.listUsers()) {
      const link = links.get(u.id);
      if (!link?.googleEmail) skipped.push(u.name);
      else {
        memberIds.push(u.id);
        if (link.familyCalendarId !== fam?.calendarId) guests.push({ id: u.id, email: link.googleEmail });
      }
    }
    return { guests, memberIds, skipped };
  }

  private async writeFamilyEvent(actor: User, e: EventInput, force: boolean, eventId?: string): Promise<WriteResult> {
    assert(isAdmin(actor), FAMILY_ADMIN_ONLY);
    const fam = await this.requireFamilyCalendar();
    const { guests, memberIds, skipped } = await this.familyGuests();
    const extra = skipped.length ? { skipped } : {};
    let ignoreUid: string | undefined;
    if (eventId) {
      const existing = await this.personal.getEvent(fam.ownerId, fam.calendarId, eventId);
      if (!existing) throw new Error('No such family event');
      ignoreUid = existing.uid;
    }
    if (!force) {
      const check = await this.checkConflicts(actor, memberIds, e, ignoreUid);
      if (check.conflicts.length || check.unchecked.length) return { ...check, ...extra };
    }
    const event = await this.personal.writeEvent(fam.ownerId, fam.calendarId, e, guests.map((g) => g.email), eventId);
    return { event, ...extra };
  }

  async adjustPoints(actor: User, targetId: string, delta: number, reason: string) {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    return this.repo.addPoints({ userId: target.id, delta, reason, by: actor.id });
  }
}
