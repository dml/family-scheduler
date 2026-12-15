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

async function saveContact(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  await getServices().weeks.setContact(actor, String(formData.get('name') ?? ''), String(formData.get('email') ?? ''));
  revalidatePath('/admin');
}

async function removeContact(formData: FormData) {
  'use server';
  const actor = await requireAdmin();
  await getServices().weeks.removeContact(actor, String(formData.get('name')));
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
  const contacts = await weeks.listContacts(actor);
  const mcpToken = (await cookies()).get('fs_mcp')?.value;
  const mcpOwnerId = await repo.getConfig<string>('mcp:actorId');
  const mcpOwner = users.find((u) => u.id === mcpOwnerId);

  return (
    <main className="stack">
      <div className="row" style={{ justifyContent: 'space-between' }}>
        <h1 style={{ margin: 0 }}>Family settings</h1>
        <a className="button" href="/week">← Week</a>
      </div>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Family calendar</h2>
        <p className="muted">
          General family events (vacations, school holidays) go into this calendar, and every family member gets them as invitations in their own Google calendars.{' '}
          {fam ? <a href="/family">Family events →</a> : null}
        </p>
        {fam && fam.ownerId !== actor.id ? <p className="muted">The calendar belongs to: {(await repo.getUser(fam.ownerId))?.name}.</p> : null}
        {calendars.length === 0 ? (
          <p className="muted">First connect your Google account (<a href="/connect">connect</a>), then create a calendar in Google Calendar, e.g. “Family”.</p>
        ) : (
          <form action={chooseFamilyCalendar} className="row">
            <label>Calendar
              <select name="calendarId" defaultValue={fam?.ownerId === actor.id ? fam.calendarId : ''}>
                <option value="" disabled>— choose —</option>
                {calendars.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </label>
            <button className="primary" type="submit">Save</button>
          </form>
        )}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Family members</h2>
        <table>
          <thead>
            <tr><th>Name</th><th>Role</th><th>Status</th><th>Invitation</th></tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td>{u.name}</td>
                <td>{u.role === 'admin' ? 'Parent' : 'Child'}</td>
                <td>{u.status === 'active' ? 'Active' : 'Invited'}</td>
                <td>
                  {u.status === 'invited' ? (
                    <div className="stack">
                      {fresh?.userId === u.id ? <code style={{ wordBreak: 'break-all' }}>{fresh.link}</code> : null}
                      <form action={reinvite}>
                        <input type="hidden" name="userId" value={u.id} />
                        <button type="submit">New link</button>
                      </form>
                    </div>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={invite} className="row" style={{ marginTop: 12 }}>
          <label>Name<input name="name" required /></label>
          <label>Role
            <select name="role" defaultValue="kid">
              <option value="kid">Child</option>
              <option value="admin">Parent</option>
            </select>
          </label>
          <button className="primary" type="submit">Invite</button>
        </form>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Contacts</h2>
        <p className="muted">Names you can share events with (e.g. “share with Toma”). Family members are included with their Google email.</p>
        <table>
          <tbody>
            {contacts.map((c) => (
              <tr key={c.name}>
                <td>{c.name}</td>
                <td>{c.email}</td>
                <td>
                  {c.family ? (
                    <span className="muted">family</span>
                  ) : (
                    <form action={removeContact}>
                      <input type="hidden" name="name" value={c.name} />
                      <button type="submit">Remove</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <form action={saveContact} className="row" style={{ marginTop: 12 }}>
          <label>Name<input name="name" required /></label>
          <label>Email<input name="email" type="email" required /></label>
          <button className="primary" type="submit">Save</button>
        </form>
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Waiting for approval</h2>
        {pending.length === 0 ? <p className="muted">Nothing waiting.</p> : null}
        {pending.map((a) => (
          <div key={a.id} className="row">
            <span>
              {users.find((u) => u.id === a.userId)?.name}: {String(a.payload.title ?? a.kind)} {a.payload.date ? `(${String(a.payload.date)})` : ''}
            </span>
            <form action={decide}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="approve" value="1" /><button type="submit">Approve</button></form>
            <form action={decide}><input type="hidden" name="id" value={a.id} /><input type="hidden" name="approve" value="0" /><button type="submit">Reject</button></form>
          </div>
        ))}
      </section>

      <section className="card">
        <h2 style={{ marginTop: 0 }}>Security</h2>
        <p className={ledgerBreak === -1 ? 'muted' : 'error'}>
          {ledgerBreak === -1 ? 'The points ledger is intact.' : `The points ledger was changed (entry no. ${ledgerBreak + 1}).`}
        </p>
        <h3>MCP token (Claude)</h3>
        <p className="muted">
          {mcpOwner ? `The active token belongs to ${mcpOwner.name}. A new token cancels the previous one.` : 'No token yet.'} Server address: <code>{env().APP_URL}/api/mcp</code>
        </p>
        {mcpToken ? (
          <p>
            Copy it now — it is shown for 5 minutes only:<br />
            <code style={{ wordBreak: 'break-all' }}>{mcpToken}</code>
          </p>
        ) : null}
        {mcpToken ? (
          <>
            <p className="muted">Config for MCP clients that connect over HTTP (Claude Code, Cursor, VS Code and others):</p>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{mcpConfig(mcpToken, false)}</pre>
            <p className="muted">For clients that only start local programs (Claude Desktop):</p>
            <pre style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-all' }}>{mcpConfig(mcpToken, true)}</pre>
          </>
        ) : null}
        <form action={newMcpToken}>
          <button type="submit">New MCP token</button>
        </form>
      </section>
    </main>
  );
}
