/**
 * Re-encrypts every system-sheet row with the current key.
 *
 * Rotation steps:
 *  1. `npm run gen:secrets` for a new APP_ENCRYPTION_KEY.
 *  2. Move the old key to APP_ENCRYPTION_OLD_KEYS as "<oldVersion>:<oldKey>", set the new key and
 *     APP_ENCRYPTION_KEY_VERSION=<oldVersion + 1>.
 *  3. `npm run system:rotate-key`, then deploy; remove the old key once everything reads fine.
 */
import { ALL_TABS } from '../src/lib/system/store';
import { services } from './_env';

const { store } = services();
const count = await store.reencryptAll(ALL_TABS);
console.log(`Re-encrypted ${count} rows with the current key.`);
