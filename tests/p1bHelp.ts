// What the tests of P1-B share: the real bridge with a scripted client, and a small workflow of code alone.
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';

export function bridge(url: string, key: string, name = 'claude-code') {
  const p = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'mcp.ts')], { env: { PATH: process.env.PATH, DOTLINE_URL: url, DOTLINE_MCP_KEY: key }, stdio: ['pipe', 'pipe', 'inherit'] }), waits = new Map<number, (x: any) => void>(); let id = 0;
  readline.createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); waits.get(m.id)?.(m); });
  const raw = (method: string, params: object = {}): Promise<any> => new Promise((done) => { waits.set(++id, done); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  return { raw, hello: () => raw('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '9.9' } }), stop: () => p.kill(),
    call: async (tool: string, args: object = {}) => { const { result } = await raw('tools/call', { name: tool, arguments: args }); let data: any; try { data = JSON.parse(result.content[0].text); } catch { data = { text: result.content[0].text }; } return { bad: result.isError === true, ...data }; } };
}
/** a caption of at most max characters, and the date */
export const graph = (max: number) => ({ summary: 'Checks the length of a caption.', steps: [{ name: 'Short enough', kind: 'check', from: 'field:Caption', rules: [{ rule: 'length', max }], fails: 'stop' }, { name: 'Date', kind: 'tool', tool: 'today', put: 'facts' }], outputs: [{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:Caption' }, { id: 'date', name: 'Date', kind: 'text', from: 'fact:วันที่' }], fields: [{ name: 'Caption', kind: 'long', must: true }], cases: [{ name: 'at the limit', given: ['x'.repeat(max)], must: ['xxx'], never: [], want: 'pass' }, { name: 'one more', given: ['x'.repeat(max + 1)], must: [], never: [], want: 'reject' }] });
