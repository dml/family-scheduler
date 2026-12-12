import { sheets, type sheets_v4 } from '@googleapis/sheets';
import { JWT } from 'google-auth-library';
import type { RowStore } from './rowStore';

/**
 * The encrypted system spreadsheet, reached with a Google Cloud service account
 * (share the sheet with the service account's email as Editor).
 * Each logical tab maps to a sheet tab with a neutral title, and every row is one cell in column A.
 */
export const SHEET_TITLES: Record<string, string> = {
  users: 't1',
  invites: 't2',
  passkeys: 't3',
  googleLinks: 't4',
  points: 't5',
  approvals: 't6',
  config: 't7',
};

function titleFor(tab: string): string {
  const title = SHEET_TITLES[tab];
  if (!title) throw new Error(`Unknown system tab: ${tab}`);
  return title;
}

export function serviceAccountAuth(jsonB64: string): JWT {
  const sa = JSON.parse(Buffer.from(jsonB64, 'base64').toString('utf8')) as { client_email: string; private_key: string };
  return new JWT({ email: sa.client_email, key: sa.private_key, scopes: ['https://www.googleapis.com/auth/spreadsheets'] });
}

export class GoogleSheetsRowStore implements RowStore {
  private api: sheets_v4.Sheets;
  private ensured = false;

  constructor(
    private spreadsheetId: string,
    auth: JWT,
  ) {
    this.api = sheets({ version: 'v4', auth });
  }

  /** Creates any missing neutral-titled tabs (t1…t7) once per process. */
  private async ensureTabs() {
    if (this.ensured) return;
    const meta = await this.api.spreadsheets.get({ spreadsheetId: this.spreadsheetId, fields: 'sheets.properties.title' });
    const existing = new Set((meta.data.sheets ?? []).map((s) => s.properties?.title));
    const missing = Object.values(SHEET_TITLES).filter((t) => !existing.has(t));
    if (missing.length) {
      await this.api.spreadsheets.batchUpdate({
        spreadsheetId: this.spreadsheetId,
        requestBody: { requests: missing.map((title) => ({ addSheet: { properties: { title } } })) },
      });
    }
    this.ensured = true;
  }

  async readAll(tab: string) {
    await this.ensureTabs();
    const res = await this.api.spreadsheets.values.get({
      spreadsheetId: this.spreadsheetId,
      range: `${titleFor(tab)}!A:A`,
      majorDimension: 'ROWS',
    });
    return (res.data.values ?? []).map((row) => String(row[0] ?? ''));
  }

  async append(tab: string, cell: string) {
    await this.ensureTabs();
    await this.api.spreadsheets.values.append({
      spreadsheetId: this.spreadsheetId,
      range: `${titleFor(tab)}!A:A`,
      valueInputOption: 'RAW',
      insertDataOption: 'INSERT_ROWS',
      requestBody: { values: [[cell]] },
    });
  }

  async update(tab: string, index: number, cell: string) {
    await this.ensureTabs();
    await this.api.spreadsheets.values.update({
      spreadsheetId: this.spreadsheetId,
      range: `${titleFor(tab)}!A${index + 1}`,
      valueInputOption: 'RAW',
      requestBody: { values: [[cell]] },
    });
  }

  async replaceAll(tab: string, cells: string[]) {
    await this.ensureTabs();
    const title = titleFor(tab);
    await this.api.spreadsheets.values.clear({ spreadsheetId: this.spreadsheetId, range: `${title}!A:A` });
    if (cells.length) {
      await this.api.spreadsheets.values.update({
        spreadsheetId: this.spreadsheetId,
        range: `${title}!A1`,
        valueInputOption: 'RAW',
        requestBody: { values: cells.map((c) => [c]) },
      });
    }
  }
}
