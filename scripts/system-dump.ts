/**
 * Decrypts and prints the system sheet for inspection: `npm run system:dump [-- --tab users]`.
 * Secrets inside records (refresh tokens) are masked unless you pass --show-secrets.
 */
import { ALL_TABS, type SystemTab } from '../src/lib/system/store';
import { arg, services } from './_env';

const { store } = services();
const only = arg('tab') as SystemTab | undefined;
const showSecrets = process.argv.includes('--show-secrets');
const mask = (k: string, v: unknown) => (!showSecrets && /token|publicKey/i.test(k) && typeof v === 'string' ? `${v.slice(0, 6)}…` : v);

for (const tab of only ? [only] : ALL_TABS) {
  const rows = await store.list<Record<string, unknown>>(tab);
  console.log(`\n== ${tab} (${rows.length}) ==`);
  for (const r of rows) console.log(JSON.stringify(r.value, mask));
}
