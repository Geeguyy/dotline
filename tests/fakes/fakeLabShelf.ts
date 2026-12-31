// A made-up Agent Lab with a shelf the test fills: any agent or team version, approved for test or release, or not, or withdrawn. Serves agentlab.link/1 on 127.0.0.1. Made-up words only.
import crypto from 'node:crypto';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { withCode } from '../../server/appAgents/shelf.ts';

export const SHELF_TOKEN = 'made-up-shelf-token-0123456789abcdef01234';
export const sha = (b: Buffer | string): string => crypto.createHash('sha256').update(b).digest('hex');
export type Entry = { kind: 'agent' | 'team'; id: string; role: string | null; version: number; status: 'draft' | 'tested' | 'approved' | 'withdrawn'; scope?: 'test' | 'release'; bytes: Buffer; evidence?: object | null; runs?: object[] };
/** a package of one agent in the form Lab exports; more: fields to put over the made-up ones */
export function agentPackage(agent: string, role: string, version: number, more: Record<string, unknown> = {}, words = `Made-up orders of ${agent}, version ${version}.`): Buffer {
  const parts = role.startsWith('slot:') ? { system: words } : Object.fromEntries(Object.entries(withCode(role).parts).map(([p, w], i) => [p, i === 0 ? `${words}\n${w}` : w]));
  const text = `${Object.entries(parts).map(([p, w]) => `## part: ${p}\n${w}`).join('\n\n')}\n`, sub = role.startsWith('slot:');
  return Buffer.from(JSON.stringify({ format: 'touchstone.agent/1', ...(sub ? { kind: 'subagent', name: `Made-up ${agent}`, what: 'ทำส่วนหนึ่งของงานแบบสมมติ', reads: 'อ่านโจทย์', slots: { [role.slice(5)]: 1 } } : { contract: withCode(role).contract }), agent, version, role, model: sub || withCode(role).model ? 'claude-sonnet-5-6' : null, effort: 'high', limits: { seconds: 120 }, changed: 'made up for a test', files: [{ path: 'orders.md', text, sha256: sha(text) }], tools: [], permissions: { network: false, files: 'none', tools: [], delegates_to: [] }, io: { input: { id: 'x', sha256: sha('in') }, output: { id: 'y', sha256: sha('out') } }, harness: { repo: 'touchstone', commit: 'abc1234', digest: sha('other code') }, evidence: { real: true, dev: { passed: 3, of: 4 }, model: 'claude-sonnet-5-6', effort: 'high' }, base: { version: 1, print: '000000' }, ...more }));
}
export function teamPackage(team: string, version: number, seats: object[], digest = sha('other code')): Buffer {
  return Buffer.from(JSON.stringify({ format: 'touchstone.team/1', team, version, name: `Made-up ${team}`, changed: 'made up', harness: { repo: 'touchstone', commit: 'abc1234', digest }, budget: { calls: 12, seconds: 600 }, seats, evidence: null }));
}

/** what this Lab says of itself, and the one way it goes wrong now. slow: ms before an address (matched by its end) answers */
export type Say = { name: string; instance: string; token: string; contract: string; scopes: string[]; slow: { end: string; ms: number } | null; seen: string[] };
export async function fakeLabShelf(port = 0, says: Partial<Say> = {}) {
  const shelf: Entry[] = [], state = { away: false, calls: 0 }, say: Say = { name: 'Made-up Lab', instance: 'test', token: SHELF_TOKEN, contract: 'agentlab.link/1', scopes: ['catalog:read', 'evidence:read', 'artifact:read'], slow: null, seen: [], ...says };
  const summary = (e: Entry) => ({ version: e.version, status: e.status, changed: 'made up', package_sha256: sha(e.bytes), approval: e.status === 'approved' || e.status === 'withdrawn' ? { scope: e.scope ?? 'release', by: 'a test of Touchstone (made up)', at: '2026-12-28T00:00:00Z', why: 'made up', package_sha256: sha(e.bytes) } : null, evidence: e.evidence ?? { real: false, passed: 3, of: 4, model: 'claude-sonnet-5-6' }, at: '2026-12-28T00:00:00Z' });
  const server = http.createServer(async (req, res) => {
    state.calls++; say.seen.push(String(req.headers.authorization ?? ''));
    if (say.slow && (req.url ?? '').endsWith(say.slow.end)) await new Promise((r) => setTimeout(r, say.slow!.ms));
    const send = (code: number, body: unknown, headers: Record<string, string> = {}) => { const b = Buffer.isBuffer(body) ? body : Buffer.from(JSON.stringify(body)); res.writeHead(code, { 'content-type': 'application/json', ...headers }); res.end(b); };
    const error = (code: number, c: string) => send(code, { error: { code: c, message: c, retryable: false } });
    if (req.headers.authorization !== `Bearer ${say.token}`) return error(401, 'unauthorized');
    const url = req.url ?? '';
    if (url === '/api/link/v1/health') return send(200, { contract: say.contract, lab: { name: say.name, commit: 'abc1234', instance: say.instance }, time: '2026-12-28T00:00:00Z', scopes: say.scopes });
    if (url === '/api/link/v1/catalog') {
      const ids = [...new Set(shelf.map((e) => `${e.kind}~${e.id}`))];
      return send(200, { contract: 'agentlab.link/1', revision: String(shelf.length), time: '2026-12-28T00:00:00Z', items: ids.map((k) => { const all = shelf.filter((e) => `${e.kind}~${e.id}` === k); return { kind: all[0].kind, id: all[0].id, role: all[0].role, name: `Made-up ${all[0].id}`, does: 'made up', versions: all.map(summary) }; }) });
    }
    const m = /^\/api\/link\/v1\/(agents|teams)\/([^/]+)\/versions\/(\d+)(\/artifact|\/evidence)?$/.exec(url);
    const e = m && shelf.find((x) => `${x.kind}s` === m[1] && x.id === m[2] && x.version === Number(m[3]));
    if (!e) return error(404, 'not_found');
    const need = m![4] === '/evidence' ? 'evidence:read' : m![4] === '/artifact' ? 'artifact:read' : 'catalog:read'; if (!say.scopes.includes(need)) return error(403, 'scope');
    if (m![4] === '/evidence') return send(200, { runs: e.runs ?? [] });
    const inside = JSON.parse(e.bytes.toString('utf8'));
    if (!m![4]) return send(200, { contract: 'agentlab.link/1', kind: e.kind, id: e.id, role: e.role, version: e.version, status: e.status, package: { format: e.kind === 'team' ? 'touchstone.team/1' : 'touchstone.agent/1', bytes: e.bytes.length, sha256: sha(e.bytes), href: `${url}/artifact` }, approval: summary(e).approval, role_contract: inside.contract ?? null, model: inside.model ?? null, effort: inside.effort ?? null, limits: inside.limits ?? null, tools: inside.tools ?? [], permissions: inside.permissions ?? null, harness: inside.harness ?? null, base: inside.base ?? null, seats: inside.seats ?? null });
    if (e.status === 'withdrawn') return error(410, 'withdrawn');
    if (e.status !== 'approved') return error(409, 'not_approved');
    return send(200, e.bytes, { 'x-content-sha256': sha(e.bytes) });
  });
  await new Promise<void>((resolve) => server.listen(port, '127.0.0.1', resolve));
  const at = (server.address() as AddressInfo).port;
  return { shelf, state, say, port: at, base: `http://127.0.0.1:${at}`, put: (e: Entry) => { shelf.push(e); return e; }, stop: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }) };
}
