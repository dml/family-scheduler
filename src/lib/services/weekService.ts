import type { NewItem, PersonalDataSource } from '../data/personal';
import { expandTemplates } from '../domain/templates';
import type { CalEvent, ISODate, Item, Lesson, LongTask, Question, Template, WeekData } from '../domain/types';
import { weekDates } from '../domain/week';
import type { Repo, User } from '../system/repo';
import { assert, canEdit, canView, isAdmin } from './permissions';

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
    const raw = await this.personal.readWeek(target.id, dates);
    const items = [...expandTemplates(raw.templates, dates, raw.items), ...raw.items.filter((i) => !i.id.startsWith('tpl:'))];
    return {
      person: { id: target.id, name: target.name, color: target.color },
      weekId,
      dates,
      lessons: raw.lessons,
      events: raw.events,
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
      await this.repo.addPoints({ userId: target.id, delta: points, reason: `Zrobione: ${item.title}`, by: actor.id, itemRef: item.id });
    }
    return { item: saved, points };
  }

  /** Admin only: reverses a tick and its points with a negative ledger entry. */
  async undoTick(actor: User, targetId: string, weekId: string, itemId: string): Promise<Item> {
    assert(isAdmin(actor), 'Tylko rodzic może cofnąć odhaczenie');
    const target = await this.target(actor, targetId, 'edit');
    const week = await this.getWeek(actor, targetId, weekId);
    const item = week.items.find((i) => i.id === itemId);
    if (!item?.done) throw new Error('Item is not done');
    const saved = await this.personal.saveItem(target.id, { ...item, done: false, doneBy: undefined, doneAt: undefined });
    const earned = (await this.repo.listPoints(target.id)).filter((p) => p.itemRef === itemId).reduce((s, p) => s + p.delta, 0);
    if (earned > 0) await this.repo.addPoints({ userId: target.id, delta: -earned, reason: `Cofnięto: ${item.title}`, by: actor.id, itemRef: itemId });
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

  /** Kids' events go straight onto their calendar (admins can delete them in Google Calendar). */
  async addEvent(actor: User, targetId: string, e: Omit<CalEvent, 'id' | 'calendarId'>): Promise<CalEvent> {
    const target = await this.target(actor, targetId, 'edit');
    return this.personal.addEvent(target.id, e);
  }

  async adjustPoints(actor: User, targetId: string, delta: number, reason: string) {
    assert(isAdmin(actor));
    const target = await this.target(actor, targetId, 'edit');
    return this.repo.addPoints({ userId: target.id, delta, reason, by: actor.id });
  }
}
