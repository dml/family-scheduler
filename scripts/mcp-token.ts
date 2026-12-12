/**
 * Creates (or replaces) the MCP bearer token for Claude Code and prints it once.
 *   npm run mcp:token -- --admin Dima
 * Only the token's SHA-256 is stored (encrypted, in the system sheet config tab).
 */
import { randomSecret, sha256Hex } from '../src/lib/crypto/cells';
import { arg, loadEnv, services } from './_env';

const e = loadEnv();
const { repo } = services();
const adminName = arg('admin');
const admins = (await repo.listUsers()).filter((u) => u.role === 'admin' && u.status === 'active');
const admin = adminName ? admins.find((a) => a.name.toLowerCase() === adminName.toLowerCase()) : admins[0];
if (!admin) {
  console.error(adminName ? `No active admin named "${adminName}".` : 'No active admin yet: register the first admin at /setup.');
  process.exit(1);
}
const token = randomSecret(32);
await repo.setConfig('mcp:tokenHash', sha256Hex(token));
await repo.setConfig('mcp:actorId', admin.id);
console.log(`MCP token for ${admin.name} (shown once):\n\n  ${token}\n`);
console.log('Add it to Claude Code:\n');
console.log(`  claude mcp add --transport http family-scheduler ${e.APP_URL}/api/mcp --header "Authorization: Bearer ${token}"\n`);
