import { parseKeyRing } from './crypto/cells';
import { GooglePersonalData } from './data/googlePersonal';
import { LocalPersonalData } from './data/localPersonal';
import type { PersonalDataSource } from './data/personal';
import type { Env } from './env';
import { WeekService } from './services/weekService';
import { GoogleSheetsRowStore, serviceAccountAuth } from './system/googleRowStore';
import { Repo } from './system/repo';
import { FileRowStore, type RowStore } from './system/rowStore';
import { SystemStore } from './system/store';

export interface Services {
  repo: Repo;
  store: SystemStore;
  personal: PersonalDataSource;
  weeks: WeekService;
}

/** Builds the app's services from an environment. Used by the server (src/lib/server.ts) and the CLI scripts. */
export function buildServices(e: Env): Services {
  const ring = parseKeyRing(e.APP_ENCRYPTION_KEY, e.APP_ENCRYPTION_KEY_VERSION, e.APP_ENCRYPTION_OLD_KEYS);
  const rows: RowStore = e.DATA_BACKEND === 'google' ? new GoogleSheetsRowStore(e.SYSTEM_SHEET_ID!, serviceAccountAuth(e.GOOGLE_SERVICE_ACCOUNT_JSON_B64!)) : new FileRowStore();
  const store = new SystemStore(rows, ring);
  const repo = new Repo(store);
  const personal: PersonalDataSource = e.DATA_BACKEND === 'google' ? new GooglePersonalData(repo, e.APP_TIMEZONE) : new LocalPersonalData();
  return { repo, store, personal, weeks: new WeekService(repo, personal) };
}
