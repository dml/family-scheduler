import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { safeEqualHex, sha256Hex } from '@/lib/crypto/cells';
import { createMcpServer } from '@/lib/mcp/server';
import { getServices } from '@/lib/server';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * Remote MCP endpoint for Claude Code (stateless Streamable HTTP, JSON responses).
 *   claude mcp add --transport http family-scheduler https://<app>/api/mcp --header "Authorization: Bearer <token>"
 * Create the token with `npm run mcp:token -- --admin <name>`; only its hash is stored.
 */
async function handle(req: Request): Promise<Response> {
  const { repo } = getServices();
  const token = req.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  const storedHash = await repo.getConfig<string>('mcp:tokenHash');
  const actorId = await repo.getConfig<string>('mcp:actorId');
  if (!token || !storedHash || !actorId || !safeEqualHex(sha256Hex(token), storedHash)) {
    return Response.json({ error: 'unauthorized' }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer' } });
  }
  const actor = await repo.getUser(actorId);
  if (!actor || actor.role !== 'admin' || actor.status !== 'active') return Response.json({ error: 'MCP token owner is not an active admin' }, { status: 403 });

  const server = createMcpServer(actor);
  const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
  await server.connect(transport);
  return transport.handleRequest(req);
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
