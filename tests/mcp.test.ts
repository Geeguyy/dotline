// MCP: an AI outside reads Brain with a key an admin made. Tested through the real protocol: a pretend client
// starts "node mcp.ts", speaks JSON-RPC on its stdin/stdout, and must get the same notes as the app's own search.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { mcpCalls, startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp(); });
after(async () => { await app.stop(); });

const SCRIPT = path.join(ROOT, 'mcp.ts');

/** a pretend MCP client (like Claude or Codex would be) talking to "node mcp.ts" on stdio */
function mcpClient(key: string) {
  const child = spawn(process.execPath, [SCRIPT], { env: { ...process.env, DOTLINE_URL: app.url, DOTLINE_MCP_KEY: key }, stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (m: any) => void>();
  readline.createInterface({ input: child.stdout }).on('line', (line) => {
    const m = JSON.parse(line);
    waiting.get(m.id)?.(m);
  });
  let next = 1;
  const request = (method: string, params: unknown = {}) => new Promise<any>((resolve) => {
    const id = next++;
    waiting.set(id, resolve);
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });
  const notify = (method: string) => child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method })}\n`);
  return { request, notify, close: () => child.kill() };
}

/** "node mcp.ts call <tool> '<json>'", run without blocking: the app answering it lives in this same process */
function commandLine(key: string, tool: string, args: unknown, name = 'DOTLINE'): Promise<{ status: number | null; stdout: string; stderr: string }> {
  const child = spawn(process.execPath, [SCRIPT, 'call', tool, JSON.stringify(args)], { env: { ...process.env, [`${name}_URL`]: app.url, [`${name}_MCP_KEY`]: key } });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d; });
  child.stderr.on('data', (d) => { stderr += d; });
  return new Promise((resolve) => child.on('close', (status) => resolve({ status, stdout, stderr })));
}

async function makeKey(username: 'admin' | 'builder' | 'builder2' | 'staff', label = 'ทดสอบ') {
  const admin = await app.login('admin');
  const { people } = (await admin.get('/api/mcp-keys')).data;
  const person = people.find((p: any) => p.username === username);
  const r = await admin.post('/api/mcp-keys', { userId: person.id, label });
  assert.equal(r.status, 200);
  return r.data as { id: string; key: string };
}

test('only an admin makes or cancels keys; the list never shows a key, only its first letters', async () => {
  const builder = await app.login('builder');
  assert.equal((await builder.get('/api/mcp-keys')).status, 403);
  assert.equal((await builder.post('/api/mcp-keys', { userId: 1, label: 'x' })).status, 403);
  const made = await makeKey('admin');
  assert.match(made.key, /^wsb_/);
  const admin = await app.login('admin');
  const list = JSON.stringify((await admin.get('/api/mcp-keys')).data);
  assert.ok(!list.includes(made.key), 'the key is shown once and never again');
  assert.ok(list.includes(made.key.slice(0, 8)));
  const row = app.context.db.prepare('SELECT * FROM mcp_keys WHERE id = ?').get(made.id) as any;
  assert.notEqual(row.key_hash, made.key, 'only a hash is stored');
  assert.equal((await builder.post(`/api/mcp-keys/${made.id}/revoke`)).status, 403);
});

test('through the real protocol, brain_search gives the same notes as the app, and the read is logged', async () => {
  const { key } = await makeKey('admin');
  const ai = mcpClient(key);
  try {
    const init = await ai.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'pretend-ai', version: '1' } });
    assert.equal(init.result.serverInfo.name, 'dotline-brain');
    assert.match(init.result.instructions, /Not in Brain/);
    ai.notify('notifications/initialized');
    const tools = (await ai.request('tools/list')).result.tools;
    assert.deepEqual(tools.map((t: any) => t.name), ['brain_search', 'brain_read', 'brain_map']);
    for (const tool of tools) {
      assert.equal(tool.annotations.readOnlyHint, true);
      assert.match(tool.description, /only from the notes/);
    }
    const r = await ai.request('tools/call', { name: 'brain_search', arguments: { query: 'ของแตกต้องทำยังไง', project: 'customer-reply' } });
    assert.equal(r.result.isError, false);

    const admin = await app.login('admin');
    const log = mcpCalls(app)[0];
    assert.match(r.result.content[0].text, /Project: ตอบลูกค้าตามนโยบาย/);
    assert.match(log.client, /^pretend-ai/);
    assert.equal(log.person, 'Orapin Sriwaree');
    assert.equal(log.arguments.query, 'ของแตกต้องทำยังไง');

    const none = await ai.request('tools/call', { name: 'brain_search', arguments: { query: 'วิธีทำพิซซ่า' } });
    assert.match(none.result.content[0].text, /^Not in Brain/);
    const read = await ai.request('tools/call', { name: 'brain_read', arguments: { project: 'ตอบลูกค้าตามนโยบาย', note: 'ของแตกระหว่างส่ง' } });
    assert.match(read.result.content[0].text, /<note>/);
    const map = await ai.request('tools/call', { name: 'brain_map', arguments: {} });
    assert.match(map.result.content[0].text, /ตอบคำถามพนักงานเรื่องวันลา/); assert.doesNotMatch(map.result.content[0].text, /นัดหมายร้านซ่อม|คนไข้/, 'nothing of the other companies');
  } finally { ai.close(); }
});

test('no tool writes or approves: anything else is refused, and the key opens no other address', async () => {
  const { key } = await makeKey('admin');
  const ai = mcpClient(key);
  try {
    await ai.request('initialize', { clientInfo: { name: 'pretend-ai' } });
    const r = await ai.request('tools/call', { name: 'job_approve', arguments: { id: 'J-1' } });
    assert.equal(r.result.isError, true);
  } finally { ai.close(); }
  for (const [method, url] of [['GET', '/api/jobs'], ['POST', '/api/jobs'], ['POST', '/api/mcp-keys']]) {
    const res = await fetch(app.url + url, { method, headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: method === 'POST' ? '{}' : undefined });
    assert.equal(res.status, 401, `${method} ${url}`);
  }
  const admin = await app.login('admin');
  const cookieOnly = await admin.post('/api/mcp/call', { tool: 'brain_map' });
  assert.equal(cookieOnly.status, 401, 'a login cookie does not open the MCP address');
});

test('a key reads only what its person may: a builder their own projects, staff nothing', async () => {
  const { key } = await makeKey('builder2');
  const map = await commandLine(key, 'brain_map', {});
  assert.equal(map.status, 0, map.stderr);
  assert.match(map.stdout, /ตอบคำถามพนักงานเรื่องวันลา/);
  assert.doesNotMatch(map.stdout, /ตอบลูกค้าตามนโยบาย/);
  const other = await commandLine(key, 'brain_search', { query: 'ของแตก', project: 'customer-reply' });
  assert.equal(other.status, 1);
  assert.match(other.stdout, /no such project/);
  const staff = await makeKey('staff');
  assert.match((await commandLine(staff.key, 'brain_map', {})).stdout, /no Brain notes/);
});

test('a cancelled key stops working at once, on stdio and on the command line', async () => {
  const made = await makeKey('admin');
  const ai = mcpClient(made.key);
  try {
    await ai.request('initialize', { clientInfo: { name: 'pretend-ai' } });
    assert.equal((await ai.request('tools/call', { name: 'brain_map', arguments: {} })).result.isError, false);
    const admin = await app.login('admin');
    assert.equal((await admin.post(`/api/mcp-keys/${made.id}/revoke`)).status, 200);
    const after = await ai.request('tools/call', { name: 'brain_map', arguments: {} });
    assert.equal(after.result.isError, true);
    assert.match(after.result.content[0].text, /does not work/);
  } finally { ai.close(); }
  const cli = await commandLine(made.key, 'brain_map', {});
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /does not work/);
});

test('a key lasts 30 days unless the admin picks other; past its date it stops, and a key with no date never works', async () => {
  const admin = await app.login('admin');
  const { people } = (await admin.get('/api/mcp-keys')).data;
  const me = people.find((p: any) => p.username === 'admin');
  const plain = (await admin.post('/api/mcp-keys', { userId: me.id, label: 'ค่าเริ่มต้น' })).data;
  const days = (Date.parse(plain.expiresAt) - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30, String(days));
  const week = (await admin.post('/api/mcp-keys', { userId: me.id, label: 'เจ็ดวัน', days: 7 })).data;
  assert.ok(Math.abs((Date.parse(week.expiresAt) - Date.now()) / 86_400_000 - 7) < 0.01);
  assert.equal((await admin.post('/api/mcp-keys', { userId: me.id, label: 'นานเกิน', days: 400 })).status, 400);
  assert.equal((await commandLine(plain.key, 'brain_map', {})).status, 0);
  app.context.db.prepare('UPDATE mcp_keys SET expires_at = ? WHERE id = ?').run(new Date(Date.now() - 1000).toISOString(), plain.id);
  const late = await commandLine(plain.key, 'brain_map', {});
  assert.equal(late.status, 1);
  assert.match(late.stderr, /has run out/);
  app.context.db.prepare('UPDATE mcp_keys SET expires_at = NULL WHERE id = ?').run(week.id);
  assert.equal((await commandLine(week.key, 'brain_map', {})).status, 1, 'a key from before expiry existed does not work');
});

test('a client that was connected when the app had its older name still gets in: its command gives TOUCHSTONE_URL and TOUCHSTONE_MCP_KEY', async () => {
  const { key } = await makeKey('admin', 'เดิม'), now = await commandLine(key, 'brain_map', {}), before = await commandLine(key, 'brain_map', {}, 'TOUCHSTONE');
  assert.equal(now.status, 0, now.stderr); assert.deepEqual(before, now);
});
