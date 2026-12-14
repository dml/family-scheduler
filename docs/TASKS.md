# Tasks for Claude Code

Work top to bottom. Each phase ends with `npm test`, `npm run typecheck` and `npm run build` passing; after any PDF change also run `npm run pdf:sample` and look at the rendered pages.
Status at hand-over: everything marked ✅ exists and was smoke-tested locally (`DATA_BACKEND=local`); Google paths compile but have **not** run against real Google yet.

## Phase 0 — what the starter already has ✅
- Encrypted system sheet (AES-256-GCM cells, tab-bound, key rotation), repo with users, invites, Google links, hash-chained points, approvals, config.
- Google sign-in (`src/lib/auth/googleLogin.ts`), first-admin setup, invites (link shown once). Passkeys were removed.
- Per-person Google OAuth, task-sheet creation, calendar listing/reading/writing (`GooglePersonalData`).
- `WeekService` with permissions, ticks + points, undo, suggestions, recurring duties, timetable, questions, long tasks, events.
- Weekly sheet PDF matching the mockup; `/api/pdf` (session or signed link).
- MCP endpoint with 14 tools; `npm run mcp:token`.
- Minimal UI (English since Dec 2026; the PDF stays Polish): `/week` (hour grid, tick to-dos), `/admin`, `/connect`, `/connect/calendars`.
- Tests: crypto, ISO weeks, sheet model, services/permissions/ledger/invites (25 passing).

## Phase 1 — real Google, end to end
1. Follow `docs/SETUP.md` to create the Google Cloud project, OAuth client, consent screen (In production) and service account; create the system sheet and share it.
2. Run locally with `DATA_BACKEND=google` and `APP_URL=http://localhost:3000`; register Dima via `/setup`, connect Google, pick calendars.
3. Verify task-sheet creation, reading the week, adding an item, ticking, and adding an event; fix whatever the real APIs disagree with.
4. Test Jegor's account early (Family Link may block an unverified app from Calendar/Drive). Record the outcome in SPEC § 8.
5. Add an integration smoke script (`scripts/google-smoke.ts`) that exercises the Google data source for one user.

## Phase 2 — deploy to Amplify
1. ✅ Amplify Gen 3 app `family-scheduler` (`amplify.jsonc`); variables and secrets set with `aws amplifygen3 var set`.
2. ✅ `APP_URL` = `https://family.larkin.link` in production (custom domain, Cloudflare DNS only); preview uses its own amplify.app URL.
3. ✅ Production callback URL added to the OAuth client's authorized redirect URIs.
3a. ✅ Git deploys: push to `master` → production, other branches/PRs → preview.
4. Check `/api/pdf` on Amplify (fonts traced via `outputFileTracingIncludes`; react-pdf is a server external package).
5. Connect Claude Code: `npm run mcp:token` against production env, then `claude mcp add --transport http …`.

## Phase 3 — app features the starter lacks
1. **Ticks made outside the app**: when reading Items, a `done=TRUE` with no matching ledger entry becomes an `approvals` row (`tick_outside_app`); admin approval awards points.
2. **Answering questions in the app** (page 2 answers typed in): `/week` question list with an answer field (`WeekService.answerQuestion` exists).
3. **Editing**: forms to add/edit/delete items, templates, questions, long tasks, timetable (admins), and kids' suggestion form + kids' "add event" form.
4. **Admin views**: point balance and ledger history per kid; manual adjust form; pending approvals with points input.
5. **Printing for both kids at once**: `/api/pdf?people=<jegor>,<ania>` button on `/week` for admins.
6. Undo-tick button for admins on done blocks in `/week`.
7. ✅ **Family calendar**: shared events with chosen family members as Google guests, collision warnings, `/family` page, MCP tools (SPEC § 3 "Family calendar").
8. ✅ **MCP events**: weekly repeating events, `list_events` / `delete_event` on a person's own calendars, family events skip people without Google (SPEC § 6).

## Phase 4 — polish and hardening
1. Rate-limit the sign-in and invite endpoints; add CSRF check (Origin header) to JSON POST routes.
2. Cache Google reads per request/week (Sheets quota ~60 reads/min/user) and batch the five tab reads with `values.batchGet`.
3. Short one-line blocks in the PDF sit slightly low; tune vertical centering. Decide the out-of-range and long-task overflow rules (SPEC § 8).
4. Web `/week`: phone layout (day-by-day view), print button per kid, today highlight.
5. ✅ Admin page: rotate MCP token from the UI. Still to do: show which Google account each person connected.
6. Accessibility pass (labels, focus, contrast) and English copy review.
7. Google OAuth verification submitted / approved (public `/` and `/privacy` pages and narrow scopes are in place; see SETUP).
8. Optional: self-hosting on the mini PC (Docker Compose, `next start`, Caddy) — the code is already portable.
