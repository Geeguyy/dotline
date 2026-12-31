// Runtime Health on the Overview of Platform Admin (server/appAgents/health.ts, web/platform-admin/pages/health.js): every state by its rule, on facts and on records; what is not known is never healthy and never 0; no AI is asked; no word of a company goes out.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { failureOf, healthOf, median, type AiFacts, type Facts, type LabFacts, type RunFact } from '../server/appAgents/health.ts';
import { TOKEN } from '../server/appAgents/link/sync.ts';
import { keepSecret } from '../server/secrets.ts';
import { agentPackage, fakeLabShelf, SHELF_TOKEN } from './fakes/fakeLabShelf.ts';
import { startTestApp } from './helpers.ts';

const NOW = Date.parse('2026-12-29T12:00:00.000Z'), ago = (h: number) => new Date(NOW - h * 3600_000).toISOString();
const lab = (x: Partial<LabFacts> = {}): LabFacts => ({ row: { state: 'connected', okAt: ago(1), triedAt: ago(1) }, hasToken: true, now: { at: ago(0), said: 'ok' }, ...x });
const ai = (x: Partial<AiFacts> = {}): AiFacts => ({ setUp: 'ready', callsLeft: 5, answer: { at: ago(1) }, failed: null, ...x });
const run = (id: string, agent: string, state: RunFact['state'], h: number, ms = 1000): RunFact => ({ id, agent, version: 1, state, ended: ago(h), ms });
const facts = (x: Partial<Facts> = {}): Facts => ({ lab: lab(), ai: ai(), set: { version: 3, at: ago(5), agents: 10, bad: [] }, runs: { real: [run('R-1', 'architect', 'done', 2)], simulated: 0, recorded: 0 }, error: null, ...x });
const of = (x: Partial<Facts>) => healthOf(facts(x), NOW);
const row = (state: string, okAt: string | null = ago(1)) => ({ state, okAt, triedAt: ago(0.5) }) as LabFacts['row'];

test('Agent Lab: each state by its rule', () => {
  const is = (x: Partial<LabFacts>) => { const l = of({ lab: lab(x) }).lab; return `${l.state} ${l.why}`; };
  assert.equal(is({}), 'healthy ok');
  assert.equal(is({ row: row('connected', ago(23.9)) }), 'healthy ok'); assert.equal(is({ row: row('connected', ago(24.1)) }), 'degraded old_sync'); assert.equal(is({ row: row('not_connected', null) }), 'degraded no_sync');
  for (const said of ['unauthorized', 'contract_mismatch', 'bad_data'] as const) { assert.equal(is({ now: { at: ago(0), said } }), `degraded ${said}`); assert.equal(is({ row: row(said) }), `degraded sync_${said}`); }
  assert.equal(is({ now: { at: ago(0), said: 'unreachable' } }), 'offline unreachable'); assert.equal(is({ row: row('unreachable') }), 'healthy ok', 'the last sync found it closed, and it answers now');
  assert.equal(is({ hasToken: false, now: null }), 'offline not_connected'); assert.equal(is({ row: null, hasToken: false, now: null }), 'unknown never'); assert.equal(is({ now: null }), 'unknown untried');
  assert.equal(of({ lab: 'unread' }).lab.state, 'unknown');
});
test('the Lab colours nothing else', () => {
  const base = of({}); for (const l of [lab({ now: { at: ago(0), said: 'unreachable' } }), lab({ hasToken: false, now: null }), 'unread' as const]) { const h = of({ lab: l }); assert.deepEqual([h.ai, h.set, h.runs], [base.ai, base.set, base.runs]); }
});
test('AI Runtime: each state by its rule, and what is known of it, apart and with its time', () => {
  const is = (x: Partial<AiFacts>) => { const a = of({ ai: ai(x) }).ai; return `${a.state} ${a.why} · ${a.configured.is} ${a.signedIn.is} ${a.reachable.is}`; };
  assert.equal(is({}), 'healthy ok · yes yes yes'); assert.equal(is({ answer: { at: ago(25) } }), 'unknown old · yes unknown unknown'); assert.equal(of({ ai: ai({ answer: { at: ago(25) } }) }).ai.signedIn.at, ago(25)); assert.equal(is({ answer: null }), 'unknown never · yes unknown unknown');
  const failed = (why: any, h = 0.5) => ({ failed: { at: ago(h), run: 'R-9', why } });
  assert.equal(is(failed(null)), 'degraded failed · yes unknown unknown'); assert.equal(is(failed('signin')), 'degraded signin · yes no yes'); assert.equal(is(failed('timeout')), 'degraded timeout · yes unknown no'); assert.equal(is(failed(null, 2)), 'healthy ok · yes yes yes', 'it answered after the failure');
  assert.equal(is({ callsLeft: 0 }), 'degraded calls · yes yes yes'); assert.equal(is({ setUp: 'missing' }).slice(0, 18), 'offline missing · '); assert.equal(is({ setUp: 'off', answer: null }), 'offline off · no unknown unknown');
  assert.equal(of({ ai: 'unread' }).ai.state, 'unknown');
});
test('the active set: a version in use that is stopped or withdrawn is named; a set that cannot be read is unknown and has no number', () => {
  assert.equal(of({}).set.state, 'healthy'); const bad = [{ role: 'architect', agent: 'architect', version: 2, why: 'withdrawn' as const }];
  assert.deepEqual([of({ set: { version: 3, at: null, agents: 10, bad } }).set.state, of({ set: { version: 3, at: null, agents: 10, bad } }).set.bad], ['degraded', bad]); assert.deepEqual([of({ set: 'unread' }).set.state, of({ set: 'unread' }).set.version, of({ set: 'unread' }).set.agents], ['unknown', null, null]);
});
test('real runs: the newest run of every agent decides; counts apart; the times are of those that succeeded', () => {
  const real = [run('R-1', 'a', 'failed', 5), run('R-2', 'a', 'done', 4, 3000), run('R-3', 'b', 'done', 6, 1000), run('R-4', 'b', 'stopped', 1), run('R-5', 'a', 'running', 0)], r = of({ runs: { real, simulated: 2, recorded: 1 } }).runs;
  assert.deepEqual([r.state, r.counts, r.running, r.median, r.slowest, r.simulated, r.recorded], ['healthy', { done: 2, failed: 1, stopped: 1 }, 1, 2000, 3000, 2, 1]);
  const bad = of({ runs: { real: [...real, run('R-6', 'b', 'failed', 0.5)], simulated: 0, recorded: 0 } }).runs; assert.equal(bad.state, 'degraded'); assert.deepEqual(bad.failing.map((x) => x.run), ['R-6']);
  for (const real of [[], [run('R-5', 'a', 'running', 0)]]) { const none = of({ runs: { real, simulated: 4, recorded: 0 } }).runs; assert.deepEqual([none.state, none.counts, none.median, none.slowest], ['unknown', null, null, null]); }
  assert.equal(of({ runs: { real: [run('R-4', 'b', 'stopped', 1)], simulated: 0, recorded: 0 } }).runs.why, 'only_stopped'); assert.equal(of({ runs: 'unread' }).runs.state, 'unknown');
  assert.deepEqual([median([]), median([5]), median([9, 1, 5]), median([1, 2, 4, 9])], [null, 5, 5, 3]);
});
test('the latest error: the failed run first, then the part that fails now, else none', () => {
  const failed = { run: 'R-1', agent: 'a', version: 1, at: ago(1), step: null, why: null, againAt: null }, away = lab({ now: { at: ago(0), said: 'unreachable' } });
  assert.equal(of({ error: failed, lab: away }).error?.of, 'run'); assert.equal(of({ lab: away }).error?.of, 'lab'); assert.equal(of({ ai: ai({ failed: { at: ago(0.1), run: 'R-9', why: null } }) }).error?.of, 'ai'); assert.equal(of({}).error, null); assert.equal(of({ lab: lab({ row: null, hasToken: false, now: null }) }).error, null); assert.equal(of({ error: 'unread' }).error?.of, 'unread');
});
test('a failure gets a kind from the sentences of the app only', () => {
  assert.equal(failureOf('ทางที่เลือกใช้ไม่ได้ตอนนี้: เรียก AI จริงครบ 12 ครั้งที่ให้ไว้แล้ว · เลือก'), 'calls'); assert.equal(failureOf('ทางที่เลือกใช้ไม่ได้ตอนนี้: x'), 'route'); assert.equal(failureOf('Claude ไม่ตอบ: หมดเวลา'), 'timeout'); assert.equal(failureOf('Claude ตอบไม่ได้: Failed to authenticate. API Error: 401'), 'signin'); assert.equal(failureOf('Tool Builder ตอบไม่ตรงแบบ 2 ครั้ง จึงหยุด: x'), 'form'); assert.equal(failureOf('zorblatt 401'), null); assert.equal(failureOf(null), null);
});

// ---------- the page ----------
const DIR = path.join(import.meta.dirname, '..', 'web', 'platform-admin'), words = await import(path.join(DIR, 'words.js')), page = await import(path.join(DIR, 'pages', 'health.js'));
test('every state and reason has its words, and the menu has nothing new', () => {
  const src = fs.readFileSync(path.join(import.meta.dirname, '..', 'server', 'appAgents', 'health.ts'), 'utf8');
  for (const k of ['healthy', 'degraded', 'offline', 'unknown', 'yes', 'no', ...['ok', 'unread', 'never', 'untried', 'not_connected', 'unreachable', 'unauthorized', 'contract_mismatch', 'bad_data', 'sync_unauthorized', 'sync_contract_mismatch', 'sync_bad_data', 'no_sync', 'old_sync'].map((x) => `l_${x}`), ...['unread', 'off', 'missing', 'calls', 'signin', 'timeout', 'failed', 'old', 'never'].map((x) => `a_${x}`), ...['ok', 'unread', 'stopped', 'withdrawn'].map((x) => `s_${x}`), ...['unread', 'none', 'only_stopped'].map((x) => `r_${x}`), 'e_lab', 'e_ai', ...['calls', 'route', 'timeout', 'signin', 'form'].map((x) => `f_${x}`)]) assert.ok(words.has(`health.${k}`), k);
  assert.doesNotMatch(src, /\.ask\(|fetch\(/, 'the reading asks nobody but the Lab, through its client'); assert.doesNotMatch(fs.readFileSync(path.join(DIR, 'app.js'), 'utf8').match(/const MENU.*/)![0], /health/);
});
test('a reading that failed, or grew old, speaks for nothing now', () => {
  const data = { at: new Date(NOW).toISOString() }; assert.equal(page.current({ data, error: null }, NOW + 60_000), data); assert.equal(page.current({ data, error: new Error('x') }, NOW), null); assert.equal(page.current({ data, error: null }, NOW + page.OLD_MS), null); assert.equal(page.current(null, NOW), null);
});

// ---------- the address, on records ----------
let app: Awaited<ReturnType<typeof startTestApp>>, shelf: Awaited<ReturnType<typeof fakeLabShelf>>, owner: Awaited<ReturnType<typeof app.login>>, asked: string, token: string;
const read = async () => { const r = await owner.get('/api/owner/runtime-health'); assert.equal(r.status, 200); return r.data; };
const lay = (id: string, agent: string, state: string, at: string, ms: number, evidence = 'live', steps: [string, string, string, string | null, number][] = []) => {
  app.context.db.prepare("INSERT INTO agent_runs (id, place, company_id, project_id, at, agent, version, evidence, state, ms) VALUES (?, 'studio', (SELECT id FROM companies LIMIT 1), 'zorblatt-project', ?, ?, 1, ?, ?, ?)").run(id, at, agent, evidence, state, ms);
  steps.forEach(([kind, name, st, error, tokens], i) => app.context.db.prepare('INSERT INTO agent_run_steps (run_id, seq, kind, name, agent, version, evidence, state, at, ms, tokens_in, input, output, error) VALUES (?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, i + 1, kind, name, kind === 'agent' ? agent : null, kind === 'agent' ? evidence : 'code', st, at, ms, tokens, 'zorblatt brief', 'zorblatt out', error));
};
before(async () => {
  shelf = await fakeLabShelf(); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-health-')); asked = path.join(dir, 'asked'); token = path.join(dir, 'token');
  const bin = path.join(dir, 'claude'); fs.writeFileSync(bin, `#!/bin/sh\ntouch "${asked}"\n`, { mode: 0o755 }); fs.writeFileSync(token, 'zorblatt-token', { mode: 0o000 }); // nobody may read it: a reading of it would fail the test
  app = await startTestApp({ latest: true, madeMode: 'claude-local', claudeTokenFile: token, claudeBin: bin, realCallShare: 5 }); owner = await app.login('owner');
});
after(async () => { await shelf.stop(); await app.stop(); fs.rmSync(path.dirname(token), { recursive: true, force: true }); });

test('it is for who manages the agents', async () => { for (const who of ['admin', 'builder', 'staff'] as const) assert.equal((await (await app.login(who)).get('/api/owner/runtime-health')).status, 403); assert.equal((await app.anonymous().get('/api/owner/runtime-health')).status, 401); });
test('a new database: unknown and none, and no number where nothing was measured', async () => {
  const h = await read();
  assert.deepEqual([h.lab.state, h.lab.okAt, h.ai.state, h.ai.answerAt, h.runs.state, h.runs.counts, h.runs.median, h.error], ['unknown', null, 'unknown', null, 'unknown', null, null, null]); assert.deepEqual([h.set.state, h.set.version], ['healthy', 1]);
});
test('the Lab: connected, closed and open again, another key, disconnected; the rest stays', async () => {
  assert.equal((await owner.put('/api/owner/lab-link', { base: shelf.base, token: SHELF_TOKEN })).status, 200); const one = await read(); assert.equal(one.lab.state, 'healthy'); const calls = shelf.state.calls; await read(); await read(); assert.equal(shelf.state.calls, calls, 'kept for 30 seconds');
  const rowOf = () => app.context.db.prepare('SELECT * FROM lab_link').get(), was = JSON.stringify(rowOf()); await read(); assert.equal(JSON.stringify(rowOf()), was, 'a reading stores nothing');
  const said = async () => { app.context.db.prepare("UPDATE lab_link SET tried_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '+' || abs(random() % 999) || ' seconds')").run(); return read(); }; // another try on record: the 30 seconds do not hold
  const port = shelf.port; await shelf.stop(); const off = await said(); assert.deepEqual([off.lab.state, off.lab.why, off.lab.okAt], ['offline', 'unreachable', one.lab.okAt]); assert.deepEqual([off.set, off.runs, off.ai.state], [one.set, one.runs, one.ai.state]);
  shelf = await fakeLabShelf(port); assert.equal((await said()).lab.state, 'healthy');
  app.context.db.prepare('UPDATE lab_link SET ok_at = ?').run(new Date(Date.now() - 25 * 3600_000).toISOString()); const stale = await said(); assert.deepEqual([stale.lab.state, stale.lab.why], ['degraded', 'old_sync']);
  keepSecret(app.context.config, TOKEN, 'made-up-other-token-0123456789abcdef'); const key = await said(); /* the Lab no longer takes the key that is kept */ assert.deepEqual([key.lab.state, key.lab.why], ['degraded', 'unauthorized']);
  await owner.post('/api/owner/lab-link/forget'); const gone = await read(); assert.deepEqual([gone.lab.state, gone.lab.why], ['offline', 'not_connected']); assert.doesNotMatch(JSON.stringify([one, off, key, gone]), new RegExp(SHELF_TOKEN));
});
test('runs, times and the error are those of the records; no word of a company goes out', async () => {
  const at = (min: number) => new Date(Date.now() - min * 60_000).toISOString(), Z = 'zorblatt secret';
  lay('R-A', 'architect', 'done', at(300), 2000, 'live', [['agent', Z, 'done', null, 10]]); lay('R-B', 'architect', 'done', at(290), 4000); lay('R-S', 'architect', 'done', at(10), 99_000, 'simulated', [['agent', Z, 'done', null, 0]]); lay('R-O', 'architect', 'failed', at(9 * 24 * 60), 1);
  lay('R-F', 'tool-builder', 'failed', at(60), 1000, 'live', [['tool', Z, 'failed', Z, 0], ['agent', Z, 'failed', `ทางที่เลือกใช้ไม่ได้ตอนนี้: เรียก AI จริงครบ 5 ครั้งที่ให้ไว้แล้ว ${Z}`, 0], ['check', 'จบไม่สำเร็จ', 'failed', Z, 0], ['tool', Z, 'failed', Z, 0]]);
  const h = await read(); assert.deepEqual([h.runs.state, h.runs.counts, h.runs.median, h.runs.slowest, h.runs.simulated], ['degraded', { done: 2, failed: 1, stopped: 0 }, 3000, 4000, 1]);
  assert.deepEqual([h.error.run, h.error.step, h.error.why, h.error.againAt], ['R-F', { kind: 'agent', agent: 'tool-builder', version: 1 }, 'calls', null]); assert.equal(h.ai.state, 'healthy', 'a question that was never sent says nothing of the AI'); assert.doesNotMatch(JSON.stringify(h), /zorblatt|company|ทาง/i);
  lay('R-G', 'tool-builder', 'done', at(30), 500); const over = await read(); assert.equal(over.runs.state, 'healthy'); assert.equal(over.error.run, 'R-F'); assert.ok(over.error.againAt > over.error.at);
  lay('R-T', 'architect', 'failed', at(5), 0, 'live', [['agent', Z, 'failed', 'Claude ตอบไม่ได้: 401 zorblatt', 0]]); const broke = await read(); assert.deepEqual([broke.ai.state, broke.ai.why, broke.ai.run, broke.ai.signedIn.is], ['degraded', 'signin', 'R-T', 'no']); assert.doesNotMatch(JSON.stringify(broke), /zorblatt/);
  app.context.db.prepare("DELETE FROM agent_runs WHERE id = 'R-T'").run(); app.context.db.prepare("UPDATE agent_run_steps SET at = ? WHERE run_id = 'R-A'").run(at(26 * 60)); const old = await read(); assert.deepEqual([old.ai.state, old.ai.why, old.ai.signedIn.is], ['unknown', 'old', 'unknown']);
});
test('a version in use that was stopped is named; records that cannot be read are unknown, and the rest stays', async () => {
  const { db } = app.context; db.prepare("INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES ('judge', 1, 1, 'zorblatt', (SELECT id FROM users LIMIT 1), ?)").run(new Date().toISOString());
  const h = await read(); assert.deepEqual([h.set.state, h.set.bad], ['degraded', [{ role: 'judge', agent: 'judge', version: 1, why: 'stopped' }]]); assert.doesNotMatch(JSON.stringify(h), /zorblatt/);
  db.exec('ALTER TABLE app_agent_stops RENAME TO stops_away'); try { const x = await read(); assert.equal(x.set.state, 'unknown'); assert.equal(x.set.version, null); assert.equal(x.runs.state, 'healthy'); } finally { db.exec('ALTER TABLE stops_away RENAME TO app_agent_stops'); }
});
test('no AI was asked and no call was counted in any of it', () => { assert.equal(fs.existsSync(asked), false); assert.equal(fs.existsSync(path.join(app.context.config.dataDir, 'real-calls.json')), false); });
test('a version that came from a Lab, in use: the set reads healthy; once that Lab takes it back, it is named', async () => {
  process.env.DOTLINE_LAB_LINK_ENV = 'test'; const own = await startTestApp({ latest: true, madeMode: 'stand-in' }), lab2 = await fakeLabShelf(), LINK = '/api/owner/lab-link';
  try {
    lab2.put({ kind: 'agent', id: 'architect', role: 'architect', version: 2, status: 'approved', scope: 'test', bytes: agentPackage('architect', 'architect', 2) });
    const me = await own.login('owner'), ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 300)); return r.data; }, set = async () => ok(await me.get('/api/owner/runtime-health')).set;
    ok(await me.put(LINK, { base: lab2.base, token: SHELF_TOKEN })); ok(await me.post(`${LINK}/import`, { kind: 'agent', id: 'architect', version: 2 })); ok(await me.put('/api/owner/agents-draft', { agent: 'architect', version: 2 }));
    ok(await me.post('/api/owner/agents-draft/use', { seen: ok(await me.get('/api/owner/agents')).draft.print, sure: true }));
    const now = await set(); assert.deepEqual([now.state, now.version, now.bad], ['healthy', 2, []]);
    lab2.shelf.find((e) => e.id === 'architect')!.status = 'withdrawn'; ok(await me.post(`${LINK}/sync`, {}));
    const back = await set(); assert.deepEqual([back.state, back.version, back.bad], ['degraded', 2, [{ role: 'architect', agent: 'architect', version: 2, why: 'withdrawn' }]]);
  } finally { delete process.env.DOTLINE_LAB_LINK_ENV; await lab2.stop(); await own.stop(); }
});
