/** Prints fresh secrets for .env.local / Amplify: `npm run gen:secrets`. Nothing is written to disk. */
import { randomBytes } from 'node:crypto';

console.log(`SESSION_SECRET=${randomBytes(32).toString('base64url')}`);
console.log(`APP_ENCRYPTION_KEY=${randomBytes(32).toString('base64')}`);
console.log('APP_ENCRYPTION_KEY_VERSION=1');
console.log(`SETUP_CODE=${randomBytes(18).toString('base64url')}`);
console.error('\nKeep a copy of APP_ENCRYPTION_KEY in your password manager: without it the system sheet cannot be read.');
