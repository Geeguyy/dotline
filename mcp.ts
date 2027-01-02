// Lets an AI outside the app (Claude, Codex, or any MCP client) read Brain and, in the latest app, do a job of the company one step at a time.
// This file only speaks the MCP protocol (JSON-RPC, one message per line on stdin/stdout) and passes each call
// to the running app with the person's key. The app checks the key, runs the tool and logs it; nothing is decided here.
//
//   DOTLINE_MCP_KEY=<key from the app> node mcp.ts                          an MCP server on stdio
//   DOTLINE_MCP_KEY=<key> node mcp.ts call brain_search '{"query":"refund"}'   one call from the command line
//   DOTLINE_URL picks the app (default http://127.0.0.1:8983)
import readline from 'node:readline';

const setting = (name: string): string | undefined => process.env[`DOTLINE_${name}`] ?? process.env[`TOUCHSTONE_${name}`]; // the second: a client that was set up when the app had its older name
const BASE = setting('URL') ?? 'http://127.0.0.1:8983';
const KEY = setting('MCP_KEY') ?? '';
const FALLBACK_INSTRUCTIONS = 'dotline Brain, read-only. Answer only from the notes the tools return, name the note and project, and say "Not in Brain" when they do not answer.';

type Rpc = { jsonrpc: '2.0'; id?: number | string | null; method?: string; params?: Record<string, any> };

/** what the web server itself answers before a call reaches the tools */
const BEFORE: Record<number, string> = { 413: 'That is too long to send at once.', 500: 'dotline had a fault. Try again. If it stays, look in the window where dotline was started.', 503: 'dotline is starting, or its data is being restored. Try again in a moment.' };
async function app(method: 'GET' | 'POST', path: string, body?: unknown): Promise<any> {
  if (!KEY) throw new Error('DOTLINE_MCP_KEY is not set. Make a key in dotline, Workspace Settings, MCP Connections.');
  let response: Response;
  try {
    response = await fetch(BASE + path, {
      method,
      headers: { authorization: `Bearer ${KEY}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new Error(`dotline could not be reached at ${BASE}. It may not be running: start it, then try again.`);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.say ?? BEFORE[response.status] ?? data.error ?? `dotline answered ${response.status}`);
  return data;
}

const callTool = (tool: string, args: unknown, client: string, clientVersion = '') => app('POST', '/api/mcp/call', { tool, arguments: args, client, clientVersion });

// ---------- one call from the command line ----------
if (process.argv[2] === 'call') {
  const [tool, json] = process.argv.slice(3);
  try {
    const result = await callTool(tool ?? '', JSON.parse(json ?? '{}'), 'command line');
    console.log(result.text);
    process.exit(result.isError ? 1 : 0);
  } catch (error) {
    console.error((error as Error).message);
    process.exit(1);
  }
}

// ---------- MCP on stdio ----------
// a client says who it is once, in initialize, or beside each request (the protocol without a session: _meta). One that says neither stays without a name here, and the app names its connection
let client = '', clientVersion = '';
const whoIs = (info: any): void => { if (!info || typeof info !== 'object') return; const name = String(info.title || info.name || ''); if (name) { client = name; clientVersion = String(info.version ?? ''); } };
const send = (message: Record<string, unknown>) => process.stdout.write(`${JSON.stringify({ jsonrpc: '2.0', ...message })}\n`);

async function answer(m: Rpc): Promise<void> {
  const id = m.id ?? null;
  whoIs(m.params?.clientInfo ?? m.params?._meta?.['io.modelcontextprotocol/clientInfo']);
  if (m.method === 'initialize') {
    const { instructions, latest } = await app('GET', '/api/mcp/tools').catch(() => ({ instructions: FALLBACK_INSTRUCTIONS, latest: false }));
    return send({ id, result: { protocolVersion: m.params?.protocolVersion ?? '2025-06-18', capabilities: { tools: {} }, serverInfo: latest ? { name: 'dotline', title: 'dotline', version: '0.1.0' } : { name: 'dotline-brain', title: 'dotline Brain', version: '0.1.0' }, instructions } });
  }
  if (m.method?.startsWith('notifications/')) return; // a notification needs no answer
  if (m.method === 'ping') return send({ id, result: {} });
  if (m.method === 'tools/list') {
    try {
      return send({ id, result: { tools: (await app('GET', '/api/mcp/tools')).tools } });
    } catch (error) {
      return send({ id, error: { code: -32000, message: (error as Error).message } });
    }
  }
  if (m.method === 'tools/call') {
    try {
      const result = await callTool(String(m.params?.name ?? ''), m.params?.arguments ?? {}, client, clientVersion);
      return send({ id, result: { content: [{ type: 'text', text: result.text }], isError: result.isError } });
    } catch (error) {
      // a refused key or a closed app is told to the AI as a tool error it can pass on, not a protocol failure
      return send({ id, result: { content: [{ type: 'text', text: (error as Error).message }], isError: true } });
    }
  }
  send({ id, error: { code: -32601, message: `There is no method ${m.method}` } });
}

readline.createInterface({ input: process.stdin }).on('line', (line) => {
  if (!line.trim()) return;
  let message: Rpc;
  try {
    message = JSON.parse(line);
  } catch {
    return send({ id: null, error: { code: -32700, message: 'The JSON could not be read' } });
  }
  answer(message).catch((error) => send({ id: message.id ?? null, error: { code: -32603, message: String(error?.message ?? error) } }));
});
