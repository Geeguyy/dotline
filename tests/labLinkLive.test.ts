// The link when things go wrong between two presses: a key or an address that does not hold leaves the link that worked; a Lab that is another one is not taken for the same; an answer that comes late is never
// written under another Lab; a withdrawn package stays blocked by its bytes; everything that was pressed is written down with who. Two made-up Labs, no AI is asked.
import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { identityOf } from '../server/appAgents/door.ts';
import { TOKEN } from '../server/appAgents/link/sync.ts';
import { secretOf } from '../server/secrets.ts';
import { agentPackage, fakeLabShelf, sha, SHELF_TOKEN, teamPackage } from './fakes/fakeLabShelf.ts';
import { startTestApp, type Client } from './helpers.ts';

type Lab = Awaited<ReturnType<typeof fakeLabShelf>>;
const OTHER_TOKEN = 'made-up-other-token-0123456789abcdef0123';
let app: Awaited<ReturnType<typeof startTestApp>>, one: Lab, two: Lab, owner: Client;
before(async () => {
  process.env.DOTLINE_LAB_LINK_ENV = 'test'; app = await startTestApp({ latest: true, madeMode: 'stand-in' }); owner = await app.login('owner');
  one = await fakeLabShelf(0, { name: 'Lab One', instance: 'one' }); two = await fakeLabShelf(0, { name: 'Lab Two', instance: 'two', token: OTHER_TOKEN });
  one.put({ kind: 'agent', id: 'architect', role: 'architect', version: 2, status: 'approved', scope: 'test', bytes: agentPackage('architect', 'architect', 2), runs: [{ id: 'run-1', suite: 'made-up', real: true, model: 'claude-sonnet-5-6', passed: 1, of: 2, by: 'a test', at: '2026-12-28T00:00:00Z', calls: 3, cases: [{ id: 'c1', passed: true, why: 'right', trace: { words: 'TRACE-WORDS' } }, { id: 'c2', passed: false, why: 'wrong', trace: null }] }] });
  one.put({ kind: 'agent', id: 'good', role: 'architect', version: 1, status: 'approved', scope: 'test', bytes: agentPackage('good', 'architect', 1) });
  two.put({ kind: 'agent', id: 'architect', role: 'architect', version: 2, status: 'withdrawn', bytes: agentPackage('architect', 'architect', 2, {}, 'The other Lab wrote other words.') });
});
after(async () => { delete process.env.DOTLINE_LAB_LINK_ENV; await one.stop(); await two.stop(); await app.stop(); });
const LINK = '/api/owner/lab-link';
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, `not refused: ${JSON.stringify(r.data).slice(0, 300)}`); assert.match(r.data.error, words); };
const rows = (sql: string, ...a: any[]) => app.context.db.prepare(sql).all(...a) as any[];
const connect = (lab: Lab, token = lab.say.token) => owner.put(LINK, { base: lab.base, token });
const sync = async () => ok(await owner.post(`${LINK}/sync`, {}));
const take = (kind: string, id: string, version: number) => owner.post(`${LINK}/import`, { kind, id, version });
const kept = () => ({ link: rows('SELECT base, state, lab, scopes, ok_at, etag FROM lab_link'), list: rows('SELECT * FROM lab_link_versions ORDER BY kind, id, version'), key: secretOf(app.context.config, TOKEN) });
const installed = () => Object.fromEntries(['app_agent_versions', 'app_subagents', 'app_agent_teams', 'app_agent_sets', 'app_agent_set_uses', 'app_agent_set_draft'].map((t) => [t, rows(`SELECT * FROM ${t}`)]));
const events = () => rows('SELECT * FROM lab_link_events ORDER BY id');
beforeEach(() => { for (const l of [one, two]) { l.say.slow = null; l.say.contract = 'agentlab.link/1'; l.say.scopes = ['catalog:read', 'evidence:read', 'artifact:read']; } one.say.instance = 'one'; });

test('a wrong key, a closed Lab and another contract each say their own state, and the link that worked is as it was', async () => {
  assert.equal(ok(await connect(one)).link.state, 'connected'); const was = kept();
  const cases: [string, () => Promise<{ status: number; data: any }>, string][] = [
    ['wrong key', () => connect(one, 'a-key-the-lab-never-made-0000000'), 'unauthorized'],
    ['wrong key elsewhere', () => connect(two, 'a-key-the-lab-never-made-0000000'), 'unauthorized'],
    ['closed', () => owner.put(LINK, { base: 'http://127.0.0.1:1', token: SHELF_TOKEN }), 'unreachable'],
    ['contract', () => { two.say.contract = 'agentlab.link/2'; return connect(two); }, 'contract_mismatch'],
  ];
  for (const [name, press, state] of cases) {
    const r = ok(await press()); assert.equal(r.tried?.state, state, name); assert.ok(r.tried.reason, name); assert.equal(r.link.state, 'connected', `${name}: the earlier link stands`);
    assert.deepEqual(kept(), was, `${name}: address, key and list are as they were`);
  }
  assert.equal((await sync()).link.state, 'connected', 'and it still works');
});

test('test connection stores nothing, says what the key may read, and never sends the kept key elsewhere', async () => {
  const was = kept(), wrote = events().length; two.say.scopes = ['catalog:read'];
  const t = ok(await owner.post(`${LINK}/test`, { base: two.base, token: OTHER_TOKEN }));
  assert.deepEqual([t.ok, t.state, t.lab.name, t.contract, t.missing, t.versions, t.sameLab], [true, 'connected', 'Lab Two', 'agentlab.link/1', ['evidence:read', 'artifact:read'], 1, false]);
  assert.equal(ok(await owner.post(`${LINK}/test`, {})).lab.name, 'Lab One', 'the kept key, at its own address');
  two.say.seen.length = 0; no(await owner.post(`${LINK}/test`, { base: two.base }), /รหัส/); no(await owner.put(LINK, { base: two.base }), /รหัส/); assert.deepEqual(two.say.seen, [], 'the kept key was not sent to another address');
  assert.equal(ok(await owner.post(`${LINK}/test`, { base: one.base, token: 'a-key-the-lab-never-made-0000000' })).state, 'unauthorized');
  assert.deepEqual(kept(), was); assert.equal(events().length, wrote);
});

test('another Lab at the same address is not taken for the one that was connected', async () => {
  await sync(); const list = kept().list; one.say.instance = 'somebody-else';
  const r = await sync(); assert.equal(r.link.state, 'bad_data'); assert.match(r.link.reason, /Lab อื่น/); assert.deepEqual(kept().list, list);
  no(await take('agent', 'good', 1), /Lab อื่น/); assert.equal(rows("SELECT * FROM app_agent_versions WHERE agent = 'good'").length, 0);
  assert.equal(ok(await connect(one)).link.state, 'connected', 'a person connects again and accepts it'); one.say.instance = 'one'; ok(await connect(one));
});

test('an answer that comes late is not written under another Lab', async () => {
  ok(await connect(one)); one.say.slow = { end: '/catalog', ms: 250 }; one.put({ kind: 'agent', id: 'late', role: 'architect', version: 1, status: 'approved', bytes: agentPackage('late', 'architect', 1) });
  const waiting = owner.post(`${LINK}/sync`, {}); await new Promise((r) => setTimeout(r, 80)); ok(await connect(two)); await waiting;
  assert.deepEqual([JSON.parse(kept().link[0].lab).name, kept().link[0].base], ['Lab Two', two.base]); assert.equal(kept().list.some((v) => v.id === 'late'), false, 'the list is of the second Lab');
  // an import that waits: nothing comes, for the Lab it came from is no longer the one connected
  one.say.slow = null; ok(await connect(one)); one.say.slow = { end: '/artifact', ms: 250 };
  const taking = take('agent', 'late', 1); await new Promise((r) => setTimeout(r, 80)); ok(await connect(two)); no(await taking, /เปลี่ยน/); assert.equal(rows("SELECT * FROM app_agent_versions WHERE agent = 'late'").length, 0);
  one.say.slow = null; ok(await connect(one));
});

test('two presses at once ask the Lab once and end as one', async () => {
  one.say.slow = { end: '/health', ms: 120 }; const n = one.state.calls, [a, b] = await Promise.all([owner.post(`${LINK}/sync`, {}), owner.post(`${LINK}/sync`, {})]);
  assert.deepEqual([ok(a).link.state, ok(b).link.state], ['connected', 'connected']); assert.equal(one.state.calls - n, 2);
});

test('a withdrawn package stays blocked by its bytes after a switch and after disconnecting; another Lab\'s withdrawn version of the same name blocks nothing', async () => {
  ok(await take('agent', 'architect', 2)); ok(await owner.put('/api/owner/agents-draft', { agent: 'architect', version: 2 }));
  ok(await connect(two)); const use = async () => owner.post('/api/owner/agents-draft/use', { seen: ok(await owner.get('/api/owner/agents')).draft.print, sure: true });
  const set = ok(await use()); void set; assert.equal(identityOf(app.context.db, 'architect')!.version, 2, 'the other Lab took back other bytes'); ok(await owner.post('/api/owner/agents-sets/1/use', {}));
  ok(await connect(one)); one.shelf.find((e) => e.id === 'architect')!.status = 'withdrawn'; await sync(); ok(await connect(two)); ok(await owner.post(`${LINK}/forget`, {}));
  const n = rows('SELECT MAX(version) AS n FROM app_agent_sets')[0].n; no(await owner.post(`/api/owner/agents-sets/${n}/use`, {}), /Lab ถอน/);
  assert.equal(rows('SELECT * FROM lab_link_withdrawn WHERE package_sha256 = ?', sha(one.shelf[0].bytes)).length, 1); one.shelf[0].status = 'approved'; ok(await connect(one)); no(await owner.post(`/api/owner/agents-sets/${n}/use`, {}), /Lab ถอน/); no(await take('agent', 'architect', 2), /ถอน/);
});

test('a team with one bad seat leaves nothing: no seat on the shelf, no file waiting, no draft', async () => {
  const good = one.put({ kind: 'agent', id: 'seat-good', role: 'architect', version: 1, status: 'approved', bytes: agentPackage('seat-good', 'architect', 1) }), bad = one.put({ kind: 'agent', id: 'seat-bad', role: 'slot:ask', version: 1, status: 'approved', bytes: agentPackage('seat-bad', 'slot:ask', 1, { tools: ['send-mail'] }) });
  one.put({ kind: 'team', id: 'team-half', role: null, version: 1, status: 'approved', bytes: teamPackage('team-half', 1, [{ role: 'architect', agent: 'seat-good', version: 1, source: 'lab', package_sha256: sha(good.bytes) }, { role: 'slot:ask', agent: 'seat-bad', version: 1, source: 'lab', package_sha256: sha(bad.bytes) }]) });
  await sync(); const was = installed(), waits = ok(await owner.get('/api/owner/agents-inbox')).packs.length;
  no(await take('team', 'team-half', 1), /send-mail/); assert.deepEqual(installed(), was); assert.equal(ok(await owner.get('/api/owner/agents-inbox')).packs.length, waits);
});

test('an approval that names no scope this app knows is no approval, and never read as released', async () => {
  one.put({ kind: 'agent', id: 'odd-scope', role: 'architect', version: 1, status: 'approved', scope: 'anything' as 'test', bytes: agentPackage('odd-scope', 'architect', 1) }); await sync();
  no(await take('agent', 'odd-scope', 1), /ไม่ได้บอกว่าใครอนุมัติ/); assert.equal(rows("SELECT * FROM app_agent_versions WHERE agent = 'odd-scope'").length, 0); await sync();
});

test('a role this app does not have, or another role in the list than in the file, is refused whatever the file says', async () => {
  one.put({ kind: 'agent', id: 'odd-role', role: 'nobody-knows', version: 1, status: 'approved', scope: 'test', bytes: agentPackage('odd-role', 'architect', 1) }); one.put({ kind: 'agent', id: 'two-roles', role: 'judge', version: 1, status: 'approved', scope: 'test', bytes: agentPackage('two-roles', 'architect', 1) });
  ok(await owner.post(`${LINK}/sync`)); no(await take('agent', 'odd-role', 1), /แอปนี้ไม่มีบทบาท "nobody-knows"/); no(await take('agent', 'two-roles', 1), /Lab บอกว่าเป็น/);
  assert.equal(app.context.db.prepare("SELECT COUNT(*) AS n FROM app_agent_versions WHERE agent IN ('odd-role', 'two-roles')").get()!.n, 0); one.shelf.splice(-2);
});
test('one version from the Lab, for reading before import: manifest, runs with their cases, no trace; a key without the right says so and the link stands', async () => {
  const v = ok(await owner.get(`${LINK}/version?kind=agent&id=architect&version=2`)); assert.deepEqual([v.roleContract, v.contractFits, v.sameHarness, v.packageSha], [3, true, false, sha(one.shelf[0].bytes)]);
  assert.deepEqual(v.runs.map((r: any) => [r.real, r.passed, r.of, r.cases]), [[true, 1, 2, [{ id: 'c1', passed: true, why: 'right' }, { id: 'c2', passed: false, why: 'wrong' }]]]); assert.doesNotMatch(JSON.stringify(v), /TRACE-WORDS/);
  one.say.scopes = ['catalog:read']; const less = ok(await owner.get(`${LINK}/version?kind=agent&id=architect&version=2`)); assert.equal(less.runs, null); assert.match(less.runsWhy, /สิทธิ์/); no(await take('agent', 'good', 1), /สิทธิ์/); assert.equal(ok(await owner.get(LINK)).link.state, 'connected');
});

test('everything pressed is written down: who, what, which Lab, which bytes, done or refused; never a key', async () => {
  const all = events(), has = (what: string, done: number) => all.some((e) => e.what === what && e.ok === done);
  for (const [what, done] of [['connect', 1], ['connect', 0], ['switch', 1], ['forget', 1], ['import', 1], ['import', 0], ['team', 0], ['activate', 1], ['back', 1], ['back', 0]] as const) assert.ok(has(what, done), `${what} ${done}`);
  const me = rows("SELECT id FROM users WHERE username = 'owner'")[0].id; assert.ok(all.every((e) => e.by_user === me && e.at)); assert.ok(all.filter((e) => !e.ok).every((e) => e.why));
  const took = all.find((e) => e.what === 'import' && e.ok); assert.deepEqual([took.agent, took.version, took.sha256, took.lab], ['architect', 2, sha(one.shelf[0].bytes), 'Lab One']); assert.ok(all.find((e) => e.what === 'activate' && e.ok).set_version >= 2);
  const page = JSON.stringify(ok(await owner.get(LINK))); for (const key of [SHELF_TOKEN, OTHER_TOKEN, 'a-key-the-lab-never-made']) { assert.ok(!JSON.stringify(all).includes(key)); assert.ok(!page.includes(key)); } assert.ok(ok(await owner.get(LINK)).link.events[0].by);
});
