# Setup

## Local development (no Google)
```bash
npm install
cp .env.example .env.local
npm run gen:secrets          # paste SESSION_SECRET, APP_ENCRYPTION_KEY, SETUP_CODE into .env.local
npm run seed:local           # optional: sample family + Jegor's week, prints invite links
npm run dev                  # http://localhost:3000
```
With `DATA_BACKEND=local` there is no Google: `/login` has a "sign in as" picker, and seeded invite links sign in directly. Sample week: `/week?week=2026-W51`.

## Google Cloud (production data)
1. Create a Google Cloud project; enable **Google Calendar API**, **Google Sheets API** and **Google Drive API**.
2. **OAuth consent screen** (Google Auth Platform): External, app name "Family Scheduler", homepage `https://family.larkin.link/`, privacy policy `https://family.larkin.link/privacy`, authorized domain `larkin.link`; scopes `openid`, `email`, `.../auth/calendar.calendarlist.readonly`, `.../auth/calendar.events`, `.../auth/drive.file`.
   - To remove the "Google hasn't verified this app" screen: verify `larkin.link` in Google Search Console (DNS TXT record at Cloudflare), let the brand check pass, then in **Verification Center** submit sensitive-scope verification with a justification per scope and an unlisted YouTube demo video (English consent screen, client ID visible in the address bar, each feature shown). Review takes up to ~10 days.
   Set publishing status to **In production** (no verification needed for a family). In "Testing" mode refresh tokens with these scopes expire after 7 days. Family members will see an "unverified app" warning once, when connecting.
3. **OAuth client** (Web application): authorized redirect URIs `http://localhost:3000/api/google/callback` and `https://<your-domain>/api/google/callback`. Put the ID and secret in `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET`.
4. **Service account** (no roles needed): create a JSON key, then `base64 -i key.json | tr -d '\n'` → `GOOGLE_SERVICE_ACCOUNT_JSON_B64`. Delete the key file afterwards.
5. **System sheet**: in Dima's Drive create an empty spreadsheet "Family Scheduler – System", share it as Editor with the service account's email (and Toma). Its ID (from the URL) → `SYSTEM_SHEET_ID`. The app creates tabs `t1`…`t7` on first use.
6. Set `DATA_BACKEND=google`.

## AWS Amplify (Gen 3)
Needs the latest AWS CLI v2 (`aws amplifygen3 help` must work) and `aws login`.
1. In the repo: `aws amplifygen3 create --name family-scheduler` (writes `amplify.jsonc`, creates the `preview` and `production` environments), then `aws amplifygen3 deploy` for a first preview.
2. Variables, per environment (`-e production`, `-e preview`): everything in `.env.example` with that environment's values (`APP_URL=https://<domain>`, `DATA_BACKEND=google`). Secrets go on stdin: `printf %s "$VALUE" | aws amplifygen3 var set NAME --secret -e production`. They apply from the next deploy.
3. Custom domain: `aws amplifygen3 domain add <domain> -e production --dns-type manual`, add the printed records at the DNS provider (Cloudflare: **DNS only**, no proxy), then `aws amplifygen3 domain verify <domain> --watch --timeout 30m`.
4. Each environment's `https://<domain>/api/google/callback` must be in the OAuth client's authorized redirect URIs, or sign-in fails there.
5. Add `https://<domain>/api/google/callback` to the OAuth client's authorized redirect URIs.
6. Git deploys: `aws amplifygen3 app edit --git . --git-branch master` (needs the Amplify Gen 3 GitHub App on the repo owner). Push to `master` → production; other branches and PRs → preview.
7. After the first production deploy open `/setup`, register Dima with `SETUP_CODE`, connect Google, then invite the others from `/admin`.

## Claude Code (MCP)
```bash
npm run mcp:token -- --admin Dima     # run with production env loaded; prints the token once
claude mcp add --transport http family-scheduler https://<domain>/api/mcp --header "Authorization: Bearer <token>"
```

## Keys
- Keep `APP_ENCRYPTION_KEY` in a password manager. Rotation: see `scripts/rotate-key.ts`.
- `npm run system:dump` decrypts the system sheet locally for inspection (tokens masked).
