// a person who owns their projects and may build in them, for the tests of P1-A
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import readline from 'node:readline';
import { makeOperator } from '../server/operator.ts';
import type { startTestApp } from './helpers.ts';
export async function ownerClient(app: Awaited<ReturnType<typeof startTestApp>>) {
  const password = crypto.randomBytes(12).toString('hex'); makeOperator(app.context.db, { username: 'test.operator', password, owner: 'owner', engineer: 'builder' });
  const me = app.anonymous(); await me.post('/api/login', { username: 'test.operator', password }); await me.post('/api/session/role', { role: 'engineer' }); return me;
}
/** a scripted client that speaks through the real mcp.ts */
export function bridge(url: string, key: string, name = 'claude-code') {
  const p = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'mcp.ts')], { env: { PATH: process.env.PATH, DOTLINE_URL: url, DOTLINE_MCP_KEY: key }, stdio: ['pipe', 'pipe', 'inherit'] }), waits = new Map<number, (x: any) => void>(); let id = 0;
  readline.createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); waits.get(m.id)?.(m); });
  const ask = (method: string, params: object = {}): Promise<any> => new Promise((done) => { waits.set(++id, done); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  return { hello: () => ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '9.9' } }), tools: async () => (await ask('tools/list')).result.tools as any[], call: async (tool: string, args: object = {}) => { const { result } = await ask('tools/call', { name: tool, arguments: args }); let data: any; try { data = JSON.parse(result.content[0].text); } catch { data = { text: result.content[0].text }; } return { bad: result.isError === true, ...data }; }, stop: () => p.kill() };
}
