/**
 * Local development only (DATA_BACKEND=local): adds the family and Jegor's sample week to .data/.
 * Users are created as "invited"; open the printed invite links (or use the /login picker) to sign in.
 *   npm run seed:local
 */
import { LocalPersonalData } from '../src/lib/data/localPersonal';
import { samplePointValues, sampleEvents, sampleItems, sampleLessons, sampleLongTasks, sampleQuestions, sampleTemplates } from '../src/lib/domain/sample';
import { loadEnv, services } from './_env';

const e = loadEnv();
if (e.DATA_BACKEND !== 'local') {
  console.error('seed:local only runs with DATA_BACKEND=local');
  process.exit(1);
}
const { repo } = services();
const personal = new LocalPersonalData();

const family = [
  { name: 'Dima', role: 'admin' as const },
  { name: 'Toma', role: 'admin' as const },
  { name: 'Jegor', role: 'kid' as const },
  { name: 'Ania', role: 'kid' as const },
];

const existing = await repo.listUsers();
for (const f of family) {
  const user = existing.find((u) => u.name === f.name) ?? (await repo.createUser(f));
  // A placeholder email so family events (guests are matched by email) work without Google.
  // Ania has no Google account in real life, so she gets none (family events skip her).
  if (f.name !== 'Ania' && !(await repo.getGoogleLink(user.id))?.googleEmail) await repo.upsertGoogleLink(user.id, { googleEmail: `${f.name.toLowerCase()}@example.local` });
  const code = await repo.createInvite(user.id);
  console.log(`${f.name.padEnd(6)} ${f.role.padEnd(5)} ${e.APP_URL}/invite/${code}`);
  if (f.name === 'Jegor') {
    const data = await personal.load(user.id);
    data.lessons = sampleLessons;
    data.templates = sampleTemplates;
    data.items = sampleItems;
    data.events = sampleEvents;
    data.questions = sampleQuestions;
    data.longTasks = sampleLongTasks;
    await personal.save(user.id, data);
    for (const [ref, pts] of Object.entries(samplePointValues)) await repo.setConfig(`points:${ref}`, pts);
  }
}
const dima = (await repo.listUsers()).find((u) => u.name === 'Dima')!;
if (!(await repo.getConfig('family:calendar'))) await repo.setConfig('family:calendar', { ownerId: dima.id, calendarId: 'family' });

console.log('\nSample week: 2026-W51 (open /week?week=2026-W51 after signing in).');
