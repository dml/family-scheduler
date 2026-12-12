# Setup

## Local development (no Google)
```bash
npm install
cp .env.example .env.local
npm run gen:secrets          # paste SESSION_SECRET, APP_ENCRYPTION_KEY, SETUP_CODE into .env.local
npm run seed:local           # optional: sample family + Jegor's week, prints invite links
npm run dev                  # http://localhost:3000
```
Passkeys work on `http://localhost` (RP_ID=localhost). Open `/setup` (or a seeded invite link) in Safari/Chrome and create a passkey. Sample week: `/week?week=2026-W51`.

## Google Cloud (production data)
1. Create a Google Cloud project; enable **Google Calendar API**, **Google Sheets API** and **Google Drive API**.
2. **OAuth consent screen**: External, app name "Family Scheduler", add scopes `openid`, `email`, `.../auth/calendar`, `.../auth/drive.file`.
   Set publishing status to **In production** (no verification needed for a family). In "Testing" mode refresh tokens with these scopes expire after 7 days. Family members will see an "unverified app" warning once, when connecting.
3. **OAuth client** (Web application): authorized redirect URIs `http://localhost:3000/api/google/callback` and `https://<your-domain>/api/google/callback`. Put the ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. **Service account** (no roles needed): create a JSON key, then `base64 -i key.json | tr -d '\n'` → `GOOGLE_SERVICE_ACCOUNT_JSON_B64`. Delete the key file afterwards.
5. **System sheet**: in Dima's Drive create an empty spreadsheet "Family Scheduler – System", share it as Editor with the service account's email (and Toma). Its ID (from the URL) → `SYSTEM_SHEET_ID`. The app creates tabs `t1`…`t7` on first use.
6. Set `DATA_BACKEND=google`.

## AWS Amplify
1. Amplify Hosting → New app → connect the Git repo (branch `main`). Amplify detects Next.js; `amplify.yml` in the repo is used.
2. Environment variables: everything in `.env.example` with production values (`APP_URL=https://<domain>`, `RP_ID=<domain>`). Mark secrets as secrets where Amplify offers it.
3. `amplify.yml` writes the variables into `.env.production` during the build, because Amplify SSR does not expose them at runtime.
4. Choose the final domain **before** anyone registers a passkey: passkeys are bound to `RP_ID`.
5. After the first deploy open `/setup`, register Dima with `SETUP_CODE`, connect Google, then invite the others from `/admin`.

## Claude Code (MCP)
```bash
npm run mcp:token -- --admin Dima     # run with production env loaded; prints the token once
claude mcp add --transport http family-scheduler https://<domain>/api/mcp --header "Authorization: Bearer <token>"
```

## Keys
- Keep `APP_ENCRYPTION_KEY` in a password manager. Rotation: see `scripts/rotate-key.ts`.
- `npm run system:dump` decrypts the system sheet locally for inspection (tokens masked).
