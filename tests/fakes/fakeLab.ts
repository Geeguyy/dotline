// A small made-up Agent Lab that serves agentlab.link/1 (docs/lab-link/CONTRACT.md 6) on 127.0.0.1, and can be told to go wrong in one way at a time. Made-up words only.
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const LAB_TOKEN = 'made-up-token-0123456789abcdef0123456789';
const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex');
export type Mode = 'right' | 'slow' | 'big' | 'redirect' | 'contract' | 'contract-header' | 'hash' | 'changed' | 'withdrawn' | 'not-json';
/** a made-up package of one agent for the role architect */
export function packageOf(version: number, words = `Made-up orders, version ${version}.`): Buffer {
  const text = `## part: system\n${words}\n`;
  return Buffer.from(JSON.stringify({ format: 'touchstone.agent/1', agent: 'lab-architect', version, role: 'architect', contract: 2, model: 'claude-sonnet-5-6', effort: 'high', limits: { seconds: 120 }, files: [{ path: 'orders.md', text, sha256: sha(text) }], tools: [], permissions: { network: false, files: 'none', tools: [], delegates_to: [] }, changed: 'made up', evidence: null }));
}

export async function fakeLab() {
  const state = { mode: 'right' as Mode, calls: [] as string[], slowMs: 400 };
  const pack = new Map<number, Buffer>([[2, packageOf(2)]]);
  const status = (v: number): string => (state.mode === 'withdrawn' && v === 2 ? 'withdrawn' : v === 3 ? 'tested' : 'approved');
  const shaOf = (v: number): string | null => (v === 3 ? null : state.mode === 'changed' && v === 2 ? sha(packageOf(2, 'Other bytes under the same version.')) : sha(pack.get(v)!));
  const summary = (v: number) => ({ version: v, status: status(v), changed: 'made up', package_sha256: shaOf(v), approval: status(v) === 'approved' ? { scope: 'test', by: 'a test script', at: '2026-12-28T00:00:00Z', why: 'made up', package_sha256: shaOf(v) } : null, evidence: { real: false, passed: 3, of: 4, model: 'claude-sonnet-5-6' }, at: '2026-12-28T00:00:00Z' });
  const catalog = () => ({ contract: 'agentlab.link/1', revision: state.mode, time: '2026-12-28T00:00:00Z', items: [{ kind: 'agent', id: 'lab-architect', role: 'architect', name: 'Lab Architect', does: 'made up', versions: [summary(2), summary(3)] }, { kind: 'agent', id: 'lab-other', role: 'nobody-here', name: 'Other', does: 'made up', versions: [] }] });
  const server = http.createServer((req, res) => {
    state.calls.push(`${req.method} ${req.url}`);
    const send = (code: number, body: unknown, headers: Record<string, string> = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(b); };
    const error = (code: number, c: string) => send(code, { error: { code: c, message: c, retryable: false } });
    if (req.headers.authorization !== `Bearer ${LAB_TOKEN}`) return error(401, 'unauthorized');
    if (req.method !== 'GET') return error(405, 'method');
    const url = req.url ?? '';
    if (state.mode === 'redirect') { res.writeHead(302, { location: 'http://127.0.0.1:1/elsewhere' }); return res.end(); }
    if (state.mode === 'contract-header') { res.writeHead(406, { 'x-link-contract': 'agentlab.link/2', 'content-type': 'application/json' }); return res.end(JSON.stringify({ error: { code: 'contract', message: 'contract', retryable: false } })); }
    if (state.mode === 'slow') { setTimeout(() => send(200, { contract: 'agentlab.link/1' }), state.slowMs); return; }
    if (url === '/api/link/v1/health') return send(200, { contract: state.mode === 'contract' ? 'agentlab.link/2' : 'agentlab.link/1', lab: { name: 'Made-up Lab', commit: 'abc1234', instance: 'test' }, time: '2026-12-28T00:00:00Z', scopes: ['catalog:read', 'artifact:read'] });
    if (url === '/api/link/v1/catalog') {
      if (state.mode === 'big') return send(200, Buffer.alloc(2 * 1024 * 1024, 32));
      if (state.mode === 'not-json') return send(200, Buffer.from('<html>not json</html>'));
      const body = Buffer.from(JSON.stringify(catalog())), etag = `"${sha(body).slice(0, 16)}"`;
      if (req.headers['if-none-match'] === etag) { res.writeHead(304, { etag }); return res.end(); }
      return send(200, body, { etag });
    }
    const m = /^\/api\/link\/v1\/agents\/lab-architect\/versions\/(\d+)(\/artifact)?$/.exec(url);
    if (!m) return error(404, 'not_found');
    const v = Number(m[1]); if (![2, 3].includes(v)) return error(404, 'not_found');
    if (!m[2]) return send(200, { contract: 'agentlab.link/1', kind: 'agent', id: 'lab-architect', role: 'architect', version: v, status: status(v), package: shaOf(v) ? { format: 'touchstone.agent/1', bytes: pack.get(v)?.length ?? 0, sha256: shaOf(v), href: `${url}/artifact` } : null, approval: summary(v).approval });
    if (status(v) === 'withdrawn') return error(410, 'withdrawn');
    if (status(v) !== 'approved') return error(409, 'not_approved');
    const bytes = state.mode === 'hash' ? packageOf(2, 'Bytes that are not the ones the manifest names.') : pack.get(v)!;
    return send(200, bytes, { 'x-content-sha256': state.mode === 'hash' ? shaOf(v)! : sha(bytes), etag: `"${sha(bytes).slice(0, 16)}"` });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = (server.address() as AddressInfo).port;
  return { state, port, base: `http://127.0.0.1:${port}`, stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
