import { unsealData } from 'iron-session';
import { currentUser } from '@/lib/auth/session';
import { todayIn, weekIdOf } from '@/lib/domain/week';
import { env } from '@/lib/env';
import { renderWeeklySheet } from '@/lib/pdf/WeeklySheet';
import { getServices } from '@/lib/server';
import type { User } from '@/lib/system/repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/pdf?people=<id>,<id>&week=2026-W51   (signed-in users)
 * GET /api/pdf?t=<signed token>                  (24-hour links from the MCP tool get_pdf_link)
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const { repo, weeks } = getServices();

  let actor: User | undefined;
  let personIds: string[];
  let weekId: string;

  const token = url.searchParams.get('t');
  if (token) {
    try {
      const data = await unsealData<{ actorId: string; personIds: string[]; weekId: string }>(token, { password: env().SESSION_SECRET, ttl: 60 * 60 * 24 });
      if (!data.actorId) throw new Error('expired');
      actor = await repo.getUser(data.actorId);
      personIds = data.personIds;
      weekId = data.weekId;
    } catch {
      return new Response('This link has expired', { status: 401 });
    }
  } else {
    actor = await currentUser();
    personIds = (url.searchParams.get('people') ?? actor?.id ?? '').split(',').filter(Boolean);
    weekId = url.searchParams.get('week') ?? weekIdOf(todayIn(env().APP_TIMEZONE));
  }
  if (!actor || actor.status !== 'active') return new Response('Please sign in', { status: 401 });

  try {
    const data = await Promise.all(personIds.map((id) => weeks.getWeek(actor!, id, weekId)));
    const pdf = await renderWeeklySheet(data);
    const names = data.map((d) => d.person.name).join('-');
    return new Response(new Uint8Array(pdf), {
      headers: {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `inline; filename="plan-${weekId}-${encodeURIComponent(names)}.pdf"`,
        'Cache-Control': 'private, no-store',
      },
    });
  } catch (err) {
    const status = (err as Error).name === 'ForbiddenError' ? 403 : 500;
    return new Response((err as Error).message, { status });
  }
}
