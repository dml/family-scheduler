# Family Scheduler — specification

Source of truth for behaviour. The architecture discussion lives in the "Family Scheduler: architecture sketch" doc; the approved print mockup is the "Family Scheduler weekly sheet" design canvas. Where they disagree, this file wins.

## 1. Family and roles

| Name | Google account | Role |
| --- | --- | --- |
| Dima | dmitry.larkin@gmail.com | admin |
| Toma | toskana1882@gmail.com | admin |
| Jegor | jegor.larkin@gmail.com | kid |
| Ania | none yet — invited once she has one | kid |

| Actor | Can do |
| --- | --- |
| Admin | Own calendars and to-dos; manage everyone's weeks; approve kids' suggestions; undo ticks; adjust points; invite members; set timetables |
| Kid | Own calendars and to-dos; see both kids' weeks (not admins'); tick own items (points count at once); add events to own calendar (no approval); suggest to-dos (admin approves) |
| Claude Code via MCP | An admin's powers, as the admin who owns the MCP token |

Rules live in `src/lib/services/permissions.ts`.

## 2. Login and first login

- Login is **Google only** ("Sign in with Google"): one OAuth sign-in both identifies the person (verified email from the ID token) and grants `calendar.calendarlist.readonly` (pick calendars), `calendar.events` (read/write events) and `drive.file` (the task sheet) with offline access — the narrowest set the features need. No passwords, no passkeys.
- Public pages (no login): `/` describes the app (signed-in people go to `/week`) and `/privacy` is the privacy policy; both are required for Google's OAuth verification, which removes the "unverified app" screen.
- A Google account signs in as the family member whose `googleLinks.googleEmail` matches it (case-insensitive). Unknown accounts are refused — the family is invite-only. Rules: `src/lib/auth/googleLogin.ts`.
- First admin: `/setup` with `SETUP_CODE` and a name, then Google sign-in; only while no active admin exists.
- Everyone else: an admin creates an invite (`/admin`) → the person opens `/invite/<code>` → signs in with Google, which binds that Google account to them and activates them → picks calendars.
  1. Invite link (one-time, 72 h; only its SHA-256 is stored).
  2. Google sign-in; the app stores the encrypted refresh token and creates the person's "Family Scheduler – <name>" spreadsheet in their Drive.
  3. The person picks which existing calendars are shown, and one calendar new events are written to.
- A signed-in person cannot connect a Google account that already belongs to another member.
- Sessions: encrypted cookie, 30 days. No session table. Logout clears it.
- Local development (`DATA_BACKEND=local`): no Google; `/login` offers a "sign in as" picker, and invite links sign in directly.

## 3. Data

### Personal (each person's Google account, readable by them)
- **Calendars**: their existing Google calendars; the app reads the chosen ones and writes new events to the chosen write calendar. Kids' events go straight on.
- **Task sheet** "Family Scheduler – <name>", tabs with a header row:

| Tab | Columns |
| --- | --- |
| Templates | id, title, weekdays (1=Mon…7=Sun, comma-separated), start, end |
| Lessons | weekday, slot, start, end, subject |
| Items | id, kind (duty/homework/task), title, date, start, end, due, templateId, done, doneBy, doneAt |
| Questions | id, date, text, answer, answeredBy |
| LongTasks | id, title, startDate, dueDate, done |

Recurring duties are expanded per week from Templates; an instance (`tpl:<templateId>:<date>`) is saved to Items the first time it is ticked.

### System sheet "Family Scheduler – System" (Dima's Drive, shared with Toma and the service account)
Tabs are neutral (`t1`…`t7`); every row is ONE encrypted cell.

| Logical tab | Holds |
| --- | --- |
| users | id, name, role, status (invited/active), color |
| invites | codeHash, userId, expiresAt, usedAt |
| passkeys | unused since login moved to Google (old rows kept) |
| googleLinks | googleEmail, refreshToken, readCalendarIds, writeCalendarId, taskSheetId |
| points | append-only, hash-chained ledger: delta, reason, itemRef, by, at, prev, hash |
| approvals | todo suggestions and ticks made outside the app, waiting for an admin |
| config | point values (`points:<templateId or itemId>`), MCP token hash and owner, settings |

### Which calendar?
- **Family calendar** (`add_family_event`): the whole family as a unit — vacations and trips together, school holidays and breaks, public holidays, family celebrations, house events (moving, guests staying). Every family member is a guest.
- **Personal** (`add_event`): one person's activity, even when others come along — trainings, lessons, doctor, a kid's party. It goes into the calendar of the person it is about (Skate Park → Jegor's calendar); the people who come along or must know (parents driving) are guests (`shareWith`, or `share_event` later).
- **Private** (`add_event`, no guests): school timetable and anything only for that person.
- When unsure, Claude asks ("for the whole family, or Jegor's with you as guests?").
- `move_to_family_calendar` moves a personal event (a whole series) onto the family calendar and invites everyone: Google `events.move` within the owner's account, otherwise copy into the family calendar then delete the original (old guests get a cancellation and a new invitation).

### Contacts (sharing)
- Name → email, admin only, on `/admin` and via MCP (`list_contacts`, `set_contact`, `remove_contact`); stored encrypted in config `contacts`. Family members are included automatically with their Google sign-in email (a manual row with the same name wins).
- Sharing takes names (case-insensitive) or raw emails. An unknown name is an error, so nothing is written until the contact exists; family members without Google are `skipped`.

### Family calendar
- One Google calendar (e.g. "Rodzina") shared with the family in Google Calendar; stored in config as `family:calendar` = `{ ownerId, calendarId }` and read/written with that parent's Google connection.
- **Duplicates**: `find_family_duplicates` / `remove_family_duplicates` (MCP) find events on a person's own calendars that repeat a family event — their guest copy (same iCalUID) or a hand-made event with the same title and time. Hand-made ones are deleted; a copy goes by taking the person off the family event's guests (`sendUpdates: none`), only when they have the family calendar in Settings.
- **`/settings` (everyone)**: Show (calendars the app reads), Personal (where new personal events go, `writeCalendarId`) and Family (`googleLinks.familyCalendarId`; must differ from Personal). A parent choosing Family also sets `family:calendar` (owner = that parent) when it differs.
- People who have the family calendar see all its events directly and are not invited; everyone else with Google is a guest. The family calendar is never counted twice in a week (it is left out of "own" events, and guest copies are dropped).
- **Every family member gets every family event** (no per-event choice) (matched by `googleLinks.googleEmail`). Google invites them, copies the event onto their own calendars and keeps the copies in sync; the app never syncs anything itself.
- A person's week shows the family events they are a guest of, in a neutral colour (web and PDF); their own guest copy (same iCalUID) is dropped so nothing shows twice. Declined invitations are left out.
- Only admins add, change and delete family events (`/family`, MCP).
- Family members without a Google account yet are left out of the guests and reported as `skipped`; the event is written for the rest.
- **Collision check (warn, not block)**: before writing a family event or a person's own event, the app looks for overlaps in each person's shown calendars plus the family events they are a guest of. If anyone is busy, nothing is written and the conflicts come back; the admin confirms with "Add anyway" (`force`). Touching edges don't count; all-day events block whole days. Events created directly in Google Calendar are not checked when made, but count as busy afterwards.

### Encryption
- One random 256-bit key (`APP_ENCRYPTION_KEY`, Amplify secret; a copy in a password manager). AES-256-GCM, fresh IV per write.
- Cell = `base64(version | iv | tag | ciphertext)`; the logical tab name is GCM associated data.
- Rotation: old keys in `APP_ENCRYPTION_OLD_KEYS`, then `npm run system:rotate-key`.
- Invite codes and the MCP token are stored as SHA-256 hashes inside encrypted records.
- Losing the key loses only system data: calendars and task sheets survive; people get new invite links and sign in with Google again.

## 4. Points
- Running balance across weeks, online only — **never printed**.
- A kid's tick counts at once; admins can undo (a negative ledger entry). Admins' own items carry no points.
- Rewards are handled outside the app.
- Point values live in the system sheet config, so kids cannot change them in their own sheet.
- Ticks made directly in a task sheet outside the app become approvals (not built yet — see TASKS).

## 5. Weekly sheet (print)

Two-page landscape A4 PDF per kid per week, 5 mm margins, no points, Polish (the web app is English; titles stay as typed). Page 1:
1. **Header**: one line — name, "Tydzień 51 · 14–20 grudnia 2026".
2. **Week calendar**: hour axis 7:00–20:30, seven day columns (weekend tinted). Every item is a block at its real time and length, so gaps show breaks.
   - Lessons: grey, subject only. Events: kid's accent color (light tint + border). To-dos: dashed outline, crossed out with a pencil.
   - Blocks ≥ 45 min (and tall enough) show "start–end" then the title; shorter blocks show "start title" on one line.
   - Items outside the range are clamped to the edge (`clipped: true`).
3. **Questions of the day**: P1, P2… under their day (numbered in date order), "odpowiedź zapisz na stronie 2".
4. **Long tasks (Gantt)**: bars across the days each task covers, "od 10.12 do 23.12", ← → when it continues beyond the week; nearest due date first, max 4 rows, then "+N więcej w aplikacji". All-day and multi-day calendar events also appear here.

Page 2 (and more if > 5 questions): one box per question (label, day, question, "Kto odpowiedział:", "Odpowiedź:" + lines), plus a notes box on the last page.

Reference renders: `docs/print-reference-page1.png`, `docs/print-reference-page2.png`.

Implementation: `buildSheetModel()` (unit-free fractions) → `WeeklySheet.tsx` (points) and `/week` (px). Check with `npm run pdf:sample`.

## 6. MCP (Claude Code)
`POST /api/mcp`, stateless Streamable HTTP, `Authorization: Bearer <token>`, created on `/admin` ("Nowy token MCP", shown once for 5 minutes together with ready `mcpServers` JSON for HTTP clients and for stdio-only clients via `mcp-remote`) or with `npm run mcp:token`. One token at a time; a new one replaces the old.
Tools: `list_people`, `get_week`, `add_item`, `add_recurring_duty`, `set_timetable`, `add_question`, `add_long_task`, `add_event`, `list_events`, `delete_event`, `share_event`, `list_contacts`, `set_contact`, `remove_contact`, `move_to_family_calendar`, `find_family_duplicates`, `remove_family_duplicates`, `complete_item`, `undo_tick`, `list_suggestions`, `approve_suggestion`, `adjust_points`, `get_pdf_link` (24 h signed link), `list_family_events`, `check_conflicts`, `add_family_event`, `update_family_event`, `delete_family_event`. `add_event` and the family tools return conflicts instead of writing unless `force: true`.
- Events take an optional `repeat: { weekdays, until }` (weekly, at most a year): Google stores an RRULE series and the app reads it back as occurrences; the conflict check covers every occurrence. Deleting an occurrence (`delete_event` with its id) cancels only that one.
- `share_event` adds contacts (by name) as guests to an event on a person's own calendar (the whole series for a repeating one; only events the person organizes). Only the guest list changes; people without Google are `skipped`.
- Every event the app writes is signed: description `#raccoons` (search Google Calendar for it) and the shared extended property `src=raccoons`; reads return it as `managed: true`.
- Travel time is part of the event: it starts earlier by the travel time and the title says so (e.g. "Skatepark (w tym 30 min dojazdu)").
- Tests: `tests/mcp.test.ts` runs the tools over an in-memory MCP connection.

## 7. Hosting and secrets
- **AWS Amplify Gen 3** (SSR), app `family-scheduler` in `us-east-1` (console: Amplify Gen 3 → Apps, not the classic "All apps" list). Managed with the AWS CLI's `aws amplifygen3`.
- Build settings live in `amplify.jsonc` (committed): install `npm ci`, build `npx @aws-amplifygen3/adapter-nextjs`, output `.amplify/` (gitignored). The build runs on AWS from the repository.
- Environments: `production` → `https://family.larkin.link` (also `family-scheduler.amplify.app`); `preview` → `https://preview-iak7--family-scheduler.amplify.app`. The custom domain's DNS records are at Cloudflare, **DNS only** (no proxy); Amplify issues and renews the certificate.
- Deploys: GitHub `dml/family-scheduler` is connected — a push to `master` deploys production, any other branch or pull request deploys preview. `aws amplifygen3 deploy [-e production]` uploads the working tree by hand.
- Variables are set per environment with `aws amplifygen3 var set NAME value -e <env>` (secrets: `printf %s "$V" | aws amplifygen3 var set NAME --secret -e <env>`); the server reads them at runtime and they apply from the next deploy. Nothing goes into `amplify.jsonc` or `.env.production`.
- `APP_URL` differs per environment, and each environment's `<APP_URL>/api/google/callback` must be an authorized redirect URI of the OAuth client. Amplify's filesystem is read-only, so deployed environments need `DATA_BACKEND=google` with the four Google values.
- Runtime and build logs: `aws amplifygen3 logs get -e <env>` (`--log-type build -d <deploymentId>` for a build).
- Google Cloud: OAuth client (Web), consent screen **In production** (unverified is fine; Testing mode expires refresh tokens after 7 days), service account for the system sheet.
- Local development: `DATA_BACKEND=local` keeps the same encrypted cells in `.data/system.json` and personal data in `.data/people/*.json`.

## 8. Open questions
- How to show an item outside 7:00–20:30 beyond clamping (currently clamped and flagged).
- Rule for weeks with more long tasks than fit (currently 4 + "+N więcej").
- Whether kids may see admins' weeks (currently no).
