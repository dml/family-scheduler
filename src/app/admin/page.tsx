import { revalidatePath } from 'next/cache';
import { cookies } from 'next/headers';
import { requireAdmin } from '@/lib/auth/session';
import { env } from '@/lib/env';
import { getServices } from '@/lib/server';

export const dynamic = 'force-dynamic';

/** The plain invite code is never stored: it is shown once, from a short-lived httpOnly cookie. */
async function flashInvite(userId: string, code: string) {
  (await cookies()).set('fs_invite', JSON.stringify({ userId, link: `${env().APP_URL}/invite/${code}` }), {
    httpOnly: true,
    sameSite: 'lax',
    secure: env().APP_URL.startsWith('https://'),
    maxAge: 300,
    path: '/admin',
  });
}

async function invite(formData: FormData) {
  'use server';
  await requireAdmin();
  const { repo } = getServices();
  const name = String(formData.get('name') ?? '').trim();
  const role = formData.get('role') === 'admin' ? 'admin' : 'kid';
  if (!name) return;
  const user = await repo.createUser({ name, role });
  await flashInvite(user.id, await repo.createInvite(user.id));
  revalidatePath('/admin');
}

async function reinvite(formData: FormData) {
  'use server';
  await requireAdmin();
  const { repo } = getServices();
  const userId = String(formData.get('userId'));
  await flashInvite(userId, await repo.createInvite(userId));
  revalidatePath('/admin');
}

async function decide(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  await getServices().weeks.approveSuggestion(actor, String(formData.get('id')), formData.get('approve') === '1');
  revalidatePath('/admin');
}

async function chooseFamilyCalendar(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  const calendarId = String(formData.get('calendarId') ?? '');
  if (calendarId) await getServices().weeks.setFamilyCalendar(actor, calendarId);
  revalidatePath('/admin');
}

/** Replaces the MCP token (owned by this admin) and shows it once, like invite links. */
async function newMcpToken() {
  'use server';
  const actor = await requireAdmin();
  const token = await getServices().repo.createMcpToken(actor.id);
  (await cookies()).set('fs_mcp', token, { httpOnly: true, sameSite: 'lax', secure: env().APP_URL.startsWith('https://'), maxAge: 300, path: '/admin' });
  revalidatePath('/admin');
}

/** Standard `mcpServers` JSON: remote HTTP with a bearer header, or (stdio-only clients) bridged through mcp-remote. */
function mcpConfig(token: string, stdio: boolean): string {
  const url = `${env().APP_URL}/api/mcp`;
  const server = stdio
    ? { command: 'npx', args: ['-y', 'mcp-remote@0.17.2', url, '--header', 'Authorization:${AUTH_HEADER}'], env: { AUTH_HEADER: `Bearer ${token}` } }
    : { type: 'http', url, headers: { Authorization: `Bearer ${token}` } };
  return JSON.stringify({ mcpServers: { 'family-scheduler': server } }, null, 2);
}

export default async function AdminPage() {
  const actor = await requireAdmin();
  const { repo, personal, weeks } = getServices();
  const fam = await weeks.familyCalendar();
  // The admin's own calendars; empty until they have connected Google.
  const calendars = await personal.listCalendars(actor.id).catch(() => []);
  const users = await repo.listUsers();
  const pending = await repo.listApprovals('pending');
  const flash = (await cookies()).get('fs_invite')?.value;
  const fresh = flash ? (JSON.parse(flash) as { userId: string; link: string }) : undefined;
  const ledgerBreak = await repo.verifyLedger();
  const mcpToken = (await cookies()).get('fs_mcp')?.value;
  const mcpOwnerId = await repo.getConfig<string>('mcp:actorId');
  const mcpOwner = users.find((u) => u.id === mcpOwnerId);

  return (
    <main className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Ustawienia rodziny</h1>
        <a className="button" href="/week">← Plan tygodnia</a>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Kalendarz rodzinny</h2>
        <p className="muted">
          Wspólne wydarzenia (urlopy, ferie, zajęcia) trafiają do tego kalendarza, a wybrane osoby dostają je jako zaproszenia w swoich kalendarzach Google.{' '}
          {fam ? <a href="/family">Wydarzenia rodzinne →</a> : null}
        </p>
        {fam && fam.ownerId !== actor.id ? <p className="muted">Kalendarz należy do: {(await repo.getUser(fam.ownerId))?.name}.</p> : null}
        {calendars.length === 0 ? (
          <p className="muted">Połącz najpierw swoje konto Google (<a href="/connect">połącz</a>), a potem utwórz w Google Calendar kalendarz np. „Rodzina”.</p>
        ) : (
          <form action={chooseFamilyCalendar} className="row">
            <label>Kalendarz
              <select name="calendarId" defaultValue={fam?.ownerId === actor.id ? fam.calendarId : ''}>
                <option value="" disabled>— wybierz —</option>
                {calendars.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <button className="primary" type="submit">Zapisz</button>
          </form>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Członkowie rodziny</h2>
        <table>
          <thead>
            <tr><th>Imię</th><th>Rola</th><th>Status</th><th>Zaproszenie</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.role === 'admin' ? 'Rodzic' : 'Dziecko'}</td>
                <td>{u.status === 'active' ? 'Aktywny' : 'Zaproszony'}</td>
                <td>
                  {u.status === 'invited' ? (
                    <div className="stack">
                      {fresh?.userId === u.id ? <code style={{ wordBreak: 'break-all' }}>{fresh.link}</code> : null}
                      <form action={reinvite}>
                        <input type="hidden" name="userId" value={u.id} />
                        <button type="submit">Nowy link</button>
                      </form>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={invite} className="row" style={{ marginTop: 12 }}>
          <label>Imię<input name="name" required /></label>
          <label>Rola
            <select name="role" defaultValue="kid">
              <option value="kid">Dziecko</option>
              <option value="admin">Rodzic</option>
            </select>
          </label>
          <button className="primary" type="submit">Zaproś</button>
        </form>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Do zatwierdzenia</h2>
        {pending.length === 0 ? <p className="muted">Nic nie czeka.</p> : null}
        {pending.map((a) => (
          <div key={a.id} className="row">
            <span>
              {users.find((u) => u.id === a.userId)?.name}: {String(a.payload.title ?? a.kind)} {a.payload.date ? `(${String(a.payload.date)})` : ''}
            </span>
            <form action={decide}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="approve" value="1" /><button type="submit">Zatwierdź</button></form>
            <form action={decide}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="approve" value="0" /><button type="submit">Odrzuć</button></form>
          </div>
        ))}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Bezpieczeństwo</h2>
        <p className={ledgerBreak === -1 ? 'muted' : 'error'}>
          {ledgerBreak === -1 ? 'Dziennik punktów jest spójny.' : `Dziennik punktów został zmieniony (wpis nr ${ledgerBreak + 1}).`}
        </p>
        <h3>Token MCP (Claude)</h3>
        <p className="muted">
          {mcpOwner ? `Aktywny token należy do: ${mcpOwner.name}. Nowy token unieważnia poprzedni.` : 'Brak tokenu.'} Adres serwera: <code>{env().APP_URL}/api/mcp</code>
        </p>
        {mcpToken ? (
          <p>
            Skopiuj teraz — pokazujemy go tylko przez 5 minut:<br />
            <code style={{ wordBreak: 'break-all' }}>{mcpToken}</code>
          </p>
        ) : null}
        {mcpToken ? (
          <>
            <p className="muted">Konfiguracja dla klientów MCP z HTTP (Claude Code, Cursor, VS Code i inne):</p>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{mcpConfig(mcpToken, false)}</pre>
            <p className="muted">Dla klientów uruchamiających tylko lokalne programy (Claude Desktop):</p>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{mcpConfig(mcpToken, true)}</pre>
          </>
        ) : null}
        <form action={newMcpToken}>
          <button type="submit">Nowy token MCP</button>
        </form>
      </section>
    </main>
  );
}
