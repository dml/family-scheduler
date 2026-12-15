# Family Scheduler

A family web app (four people: Dima and Toma are admins, Jegor and Ania are kids) for weekly calendars and to-dos, with a printable two-page weekly sheet per kid and an MCP server for Claude Code.
Read `docs/SPEC.md` before changing behaviour, and pick work from `docs/TASKS.md`.

## Stack
- Next.js 16 (App Router, TypeScript, React 19) — deploys to AWS Amplify Gen 3 (SSR, `amplify.jsonc`, `aws amplifygen3`; push to `master` = production) and runs as a plain Node server.
- Login: Google only (OAuth sign-in = identity + Calendar/Drive access, invite-only); sessions in an encrypted cookie (`iron-session`).
- Data: each person's own Google account (their calendars + a "Family Scheduler – <name>" spreadsheet) and one fully encrypted system spreadsheet reached with a service account.
- Web styling: Tailwind CSS v4 (`@tailwindcss/postcss`, `postcss.config.mjs`). Config lives in `src/app/globals.css` (`@theme` tokens `ink`, `muted`, `rule`, `soft`, `accent`); hand-written rules sit in `@layer base`/`components` so utilities override them. Tailwind does not apply to the PDF.
- PDF: `@react-pdf/renderer` with bundled Inter / Space Grotesk TTFs in `assets/fonts` (Polish glyphs).
- MCP: stateless Streamable HTTP at `/api/mcp` (`@modelcontextprotocol/sdk`), bearer token.

## Commands
- `npm run dev` — app on http://localhost:3000 (use `DATA_BACKEND=local`; no Google needed)
- `npm test` · `npm run typecheck` · `npm run build`
- `npm run pdf:sample` — renders the sample week to `out/sample-week.pdf`; render pages with `pdftoppm -png` and look at them after any PDF change
- `npm run seed:local` — sample family + Jegor's week in `.data/`, prints invite links
- `npm run gen:secrets` · `npm run mcp:token -- --admin Dima` · `npm run system:dump` · `npm run system:rotate-key`

## Layout
- `src/lib/domain` — pure types, ISO-week helpers (Polish and English labels), `sheetModel.ts` (the layout model shared by PDF and web; `lang` option), sample data
- `src/lib/crypto/cells.ts` — AES-256-GCM cell encryption, hashing, points hash chain
- `src/lib/system` — encrypted system sheet: `RowStore` (Google / file / memory) → `SystemStore` → `Repo`
- `src/lib/data` — per-person data: `PersonalDataSource` with Google and local-JSON implementations
- `src/lib/services` — `WeekService` (all business rules) and `permissions.ts`
- `src/lib/auth` — Google sign-in rules (`googleLogin.ts`) and sessions; `src/lib/google/oauth.ts` — per-person Google OAuth
- `src/lib/pdf/WeeklySheet.tsx` — the printed sheet; `src/lib/mcp/server.ts` — MCP tools
- `src/app` — pages (English UI) and route handlers; `scripts/` — CLI tools; `tests/` — vitest

## Rules
- The web UI and app messages are English; the printed PDF is Polish (`buildSheetModel` defaults to `lang: 'pl'`, `/week` passes `'en'`). Event and to-do titles are whatever the family types (often Polish). Weeks start on Monday. Times are 'HH:MM' in `APP_TIMEZONE` (Europe/Warsaw).
- Every permission check goes through `services/permissions.ts`; web routes and MCP tools both call `WeekService`, never the data sources directly.
- Never print points on the PDF. Points, approvals, invites and Google tokens live only in the encrypted system sheet; point values are keyed by template or item id there, never in a kid's own sheet.
- Every system-sheet write goes through `SystemStore` (one encrypted cell per row, tab name as GCM associated data). The points ledger is append-only and hash-chained: add correcting entries, never edit old ones.
- Store only hashes of invite codes and the MCP token. Never log secrets, tokens or decrypted records.
- Server-only modules import `server-only`; CLI scripts use `src/lib/factory.ts` instead of `src/lib/server.ts`.
- The PDF must stay one landscape A4 page 1 (5 mm margins) plus answer pages: after layout changes run `npm run pdf:sample` and check the page count and the rendered PNGs.
- Do not commit `.env*` files, `.data/` or `out/`.
