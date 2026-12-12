# Family Scheduler

Weekly calendars and to-dos for our family of four, with a printable two-page weekly sheet per kid and an MCP server for Claude Code.

- Login with Apple passkeys; each person's calendars and task sheet stay in their own Google account.
- App data (users, passkeys, Google tokens, points, approvals) lives in one fully encrypted Google Sheet.
- Printed sheet (landscape A4): hour-grid week calendar, questions of the day, long-task Gantt; answers on page 2. No points on paper.
- Next.js 16 on AWS Amplify; portable to a self-hosted Node server.

```bash
npm install && cp .env.example .env.local && npm run gen:secrets   # fill .env.local
npm run seed:local && npm run dev
npm run pdf:sample   # out/sample-week.pdf
npm test
```

- `CLAUDE.md` — conventions for Claude Code
- `docs/SPEC.md` — behaviour and data model
- `docs/TASKS.md` — what to build next, in order
- `docs/SETUP.md` — Google Cloud, Amplify and MCP setup
