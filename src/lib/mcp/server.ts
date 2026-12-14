import 'server-only';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { sealData } from 'iron-session';
import { z } from 'zod';
import { todayIn, weekIdOf } from '../domain/week';
import { env } from '../env';
import type { Services } from '../factory';
import { getServices } from '../server';
import type { User } from '../system/repo';

/**
 * MCP tools for managing the family's weeks from Claude Code.
 * Every tool runs as the admin the MCP token belongs to and goes through WeekService,
 * so the same permission rules apply as in the web app.
 */
const time = z.string().regex(/^\d{1,2}:\d{2}$/, 'HH:MM');
const date = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'YYYY-MM-DD');
const week = z.string().regex(/^\d{4}-W\d{2}$/, 'e.g. 2026-W51').optional().describe('ISO week, default: this week');

const eventShape = {
  title: z.string().min(1),
  date,
  start: time.optional(),
  end: time.optional(),
  allDay: z.boolean().optional(),
  endDate: date.optional().describe('Last day (inclusive) of an all-day / multi-day event'),
  repeat: z
    .object({ weekdays: z.array(z.number().int().min(1).max(7)).min(1).describe('1=Mon … 7=Sun'), until: date.describe('Last day of the series (inclusive, max 1 year)') })
    .optional()
    .describe('Weekly repeating event, e.g. trainings'),
};

const json = (value: unknown) => ({ content: [{ type: 'text' as const, text: JSON.stringify(value, null, 2) }] });

export function createMcpServer(actor: User, { repo, weeks }: Pick<Services, 'repo' | 'weeks'> = getServices()): McpServer {
  const thisWeek = () => weekIdOf(todayIn(env().APP_TIMEZONE));
  const server = new McpServer({ name: 'family-scheduler', version: '0.1.0' });

  server.registerTool('list_people', { description: 'List family members with their ids, roles and point balances.' }, async () => {
    const users = await repo.listUsers();
    return json(await Promise.all(users.map(async (u) => ({ id: u.id, name: u.name, role: u.role, status: u.status, points: u.role === 'kid' ? await repo.balance(u.id) : undefined }))));
  });

  server.registerTool(
    'get_week',
    { description: "Get a person's week: lessons, events, scheduled items, questions of the day and long tasks.", inputSchema: { personId: z.string(), week } },
    async ({ personId, week: w }) => json(await weeks.getWeek(actor, personId, w ?? thisWeek())),
  );

  server.registerTool(
    'add_item',
    {
      description: 'Schedule a duty, homework or one-off task on a day (optionally with a time slot and point value).',
      inputSchema: { personId: z.string(), kind: z.enum(['duty', 'homework', 'task']), title: z.string().min(1), date, start: time.optional(), end: time.optional(), due: date.optional(), points: z.number().int().min(0).optional() },
    },
    async ({ personId, points, ...item }) => json(await weeks.addItem(actor, personId, item, points)),
  );

  server.registerTool(
    'add_recurring_duty',
    {
      description: 'Add a recurring duty (weekdays 1=Mon … 7=Sun) with a time slot and optional points.',
      inputSchema: { personId: z.string(), title: z.string().min(1), weekdays: z.array(z.number().int().min(1).max(7)).min(1), start: time, end: time, points: z.number().int().min(0).optional() },
    },
    async ({ personId, points, ...t }) => json(await weeks.addRecurringDuty(actor, personId, t, points)),
  );

  server.registerTool(
    'set_timetable',
    {
      description: "Replace a kid's school timetable (all lessons).",
      inputSchema: { personId: z.string(), lessons: z.array(z.object({ weekday: z.number().int().min(1).max(7), slot: z.number().int().min(1), start: time, end: time, subject: z.string() })) },
    },
    async ({ personId, lessons }) => {
      await weeks.setTimetable(actor, personId, lessons);
      return json({ ok: true, lessons: lessons.length });
    },
  );

  server.registerTool(
    'add_question',
    { description: 'Add a question of the day the kid should find out (printed on page 1, answered on page 2).', inputSchema: { personId: z.string(), date, text: z.string().min(1) } },
    async ({ personId, date: d, text }) => json(await weeks.addQuestion(actor, personId, d, text)),
  );

  server.registerTool(
    'add_long_task',
    { description: 'Add a long-running task shown as a Gantt bar (e.g. read a book, prepare a present).', inputSchema: { personId: z.string(), title: z.string().min(1), startDate: date, dueDate: date } },
    async ({ personId, ...t }) => json(await weeks.addLongTask(actor, personId, t)),
  );

  server.registerTool(
    'add_event',
    {
      description:
        "Add an event (optionally weekly repeating) to the person's chosen Google calendar. Travel time is part of the event: start earlier by the travel time and say so in the title, e.g. 'Skate Park (incl. 30 min travel)' or in Polish 'Skatepark (w tym 30 min dojazdu)'. Write titles in the language the user uses. If the person is already busy then, nothing is added and the conflicts are returned; ask the user, then call again with force: true.",
      inputSchema: { personId: z.string(), ...eventShape, force: z.boolean().optional() },
    },
    async ({ personId, force, ...e }) => json(await weeks.addEvent(actor, personId, e, force)),
  );

  server.registerTool(
    'list_events',
    {
      description: "List events on a person's own shown calendars between two dates (inclusive), with id and calendarId. Repeating events come back as separate occurrences. managed: true = created by this app; the others were added by hand in Google Calendar. Family events: list_family_events.",
      inputSchema: { personId: z.string(), from: date, to: date },
    },
    async ({ personId, from, to }) => json(await weeks.listEvents(actor, personId, from, to)),
  );

  server.registerTool(
    'delete_event',
    {
      description: "Delete an event from a person's own calendar (id and calendarId from list_events). For an occurrence of a repeating event only that occurrence is cancelled. Family events: delete_family_event.",
      inputSchema: { personId: z.string(), calendarId: z.string(), eventId: z.string() },
    },
    async ({ personId, calendarId, eventId }) => {
      await weeks.deleteEvent(actor, personId, calendarId, eventId);
      return json({ deleted: eventId });
    },
  );

  server.registerTool(
    'share_event',
    {
      description: "Add family members as guests to an event on a person's own calendar (id and calendarId from list_events); they get a Google invitation. Given one occurrence of a repeating event, the whole series is shared, so call it once per series. Only events the person organizes can be shared. People without Google come back in skipped. Family events: update_family_event.",
      inputSchema: { personId: z.string(), calendarId: z.string(), eventId: z.string(), withPersonIds: z.array(z.string()).min(1) },
    },
    async ({ personId, calendarId, eventId, withPersonIds }) => json(await weeks.shareEvent(actor, personId, calendarId, eventId, withPersonIds)),
  );

  server.registerTool(
    'list_family_events',
    { description: 'List events on the shared family calendar between two dates, with attendeeIds (who each event is for).', inputSchema: { from: date, to: date } },
    async ({ from, to }) => json(await weeks.listFamilyEvents(actor, from, to)),
  );

  server.registerTool(
    'check_conflicts',
    { description: 'Check who of these people is already busy at this time (own calendars and family events). Writes nothing.', inputSchema: { personIds: z.array(z.string()).min(1), ...eventShape } },
    async ({ personIds, ...e }) => json(await weeks.checkConflicts(actor, personIds, e)),
  );

  server.registerTool(
    'add_family_event',
    {
      description:
        'Add an event to the shared family calendar for some family members (e.g. a vacation for everyone, a lesson for two). Google invites them and puts it on their calendars; people without a Google account are left out and listed in `skipped`. If anyone is busy, nothing is added and the conflicts are returned; ask the user, then call again with force: true.',
      inputSchema: { personIds: z.array(z.string()).min(1), ...eventShape, force: z.boolean().optional() },
    },
    async ({ force, ...input }) => json(await weeks.addFamilyEvent(actor, input, force)),
  );

  server.registerTool(
    'update_family_event',
    {
      description: 'Replace a family event (title, time, who it is for); every guest’s copy is updated. Conflicts are returned as in add_family_event.',
      inputSchema: { eventId: z.string(), personIds: z.array(z.string()).min(1), ...eventShape, force: z.boolean().optional() },
    },
    async ({ eventId, force, ...input }) => json(await weeks.updateFamilyEvent(actor, eventId, input, force)),
  );

  server.registerTool(
    'delete_family_event',
    { description: 'Delete a family event; it disappears from every guest’s calendar.', inputSchema: { eventId: z.string() } },
    async ({ eventId }) => {
      await weeks.deleteFamilyEvent(actor, eventId);
      return json({ deleted: eventId });
    },
  );

  server.registerTool(
    'complete_item',
    { description: 'Mark an item done (points count at once).', inputSchema: { personId: z.string(), week, itemId: z.string() } },
    async ({ personId, week: w, itemId }) => json(await weeks.completeItem(actor, personId, w ?? thisWeek(), itemId)),
  );

  server.registerTool(
    'undo_tick',
    { description: 'Undo a tick and reverse its points.', inputSchema: { personId: z.string(), week, itemId: z.string() } },
    async ({ personId, week: w, itemId }) => json(await weeks.undoTick(actor, personId, w ?? thisWeek(), itemId)),
  );

  server.registerTool('list_suggestions', { description: 'List pending suggestions from kids and ticks made outside the app.' }, async () => json(await repo.listApprovals('pending')));

  server.registerTool(
    'approve_suggestion',
    { description: 'Approve or reject a pending suggestion; approved todo suggestions are added to the kid’s week.', inputSchema: { approvalId: z.string(), approve: z.boolean(), points: z.number().int().min(0).optional() } },
    async ({ approvalId, approve, points }) => json((await weeks.approveSuggestion(actor, approvalId, approve, points)) ?? { ok: true }),
  );

  server.registerTool(
    'adjust_points',
    { description: "Add or subtract points from a kid's balance with a reason.", inputSchema: { personId: z.string(), delta: z.number().int(), reason: z.string().min(1) } },
    async ({ personId, delta, reason }) => json(await weeks.adjustPoints(actor, personId, delta, reason)),
  );

  server.registerTool(
    'get_pdf_link',
    { description: 'Get a 24-hour link to the printable weekly sheet PDF for one or more people.', inputSchema: { personIds: z.array(z.string()).min(1), week } },
    async ({ personIds, week: w }) => json({ url: await pdfLink(actor, personIds, w ?? thisWeek()) }),
  );

  return server;
}

/** A signed, expiring PDF link (no login needed to open it). */
export async function pdfLink(actor: User, personIds: string[], weekId: string): Promise<string> {
  const token = await sealData({ actorId: actor.id, personIds, weekId }, { password: env().SESSION_SECRET, ttl: 60 * 60 * 24 });
  return `${env().APP_URL}/api/pdf?t=${encodeURIComponent(token)}`;
}
