// Who answers is chosen for one project: Claude Code or Codex, the model, the effort. The server keeps it and checks it at every question; the agent, its version and the set stay. The AI is the pretend programs of tests/fakes.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { claudeCatalog } from '../server/ai/catalog.ts';
import { connectionOf, REASONS } from '../server/ai/connection.ts';
import { withOperatorAi } from '../server/ai/operator.ts';
import { agentForRole } from '../server/appAgents/door.ts';
import { inCompany } from '../server/companyScope.ts';
import { makeOperator } from '../server/operator.ts';
import { FIRST } from './fakes/workflowAnswers.ts';
import { startTestApp, type Client } from './helpers.ts';

const FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex'), WORDS = 'Turn a product note into a short post.', AI = '/api/owner/ai-connection', LISTS = '/api/studio/choices';
const OVER = { latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 60, pretendAi: true };
const BIG = { provider: 'codex', model: 'gpt-test-big', effort: 'high' }, SMALL = { provider: 'codex', model: 'gpt-test-small', effort: 'low' };
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, start: { provider: string; model: string; effort: string }, other: { provider: string; model: string; effort: string };
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const no = async (p: Promise<{ status: number; data: any }>, code: string | null, status = 409) => { const r = await p; assert.deepEqual([r.status, r.data.code ?? null], [status, code], JSON.stringify(r.data).slice(0, 300)); return r.data; };
const as = async (role: string) => ok(await me.post('/api/session/role', { role }));
const root = (p: string) => path.join(app.context.config.localDir, 'ai', p), lines = (f: string) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim().split('\n').map((x) => JSON.parse(x)) : []);
/** what each program was really asked: its arguments, newest last */
const claudes = () => lines(path.join(root('claude'), 'home', 'asked.jsonl')).map((x) => x.args as string[]), codexes = () => lines(path.join(root('codex'), 'config', 'calls.jsonl')).filter((a: string[]) => a[0] === 'exec') as string[][];
const asked = () => [claudes().length, codexes().length], runs = () => (app.context.db.prepare('SELECT COUNT(*) AS n FROM agent_runs').get() as { n: number }).n, row = (id: string) => app.context.db.prepare('SELECT * FROM agent_runs WHERE id = ?').get(id) as any;
const counts = async () => { await as('owner'); const c = Object.fromEntries(ok(await me.get(AI)).providers.map((p: any) => [p.id, p.calls.left])); await as('engineer'); return c as { claude: number; codex: number }; };
const fresh = async (who = me) => ok(await who.post('/api/projects', { name: 'Chosen', about: '', from: 'draft' })).id as string;
const choose = (id: string, body: object, who = me) => who.post(`/api/studio/projects/${id}/choice`, body), chosen = async (id: string) => ok(await me.get(LISTS)).projects[id] ?? null;
const propose = (id: string, more: object = {}) => me.in(id).post('/api/architect/propose', { words: WORDS, ...more }), last = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id).thread.at(-1);
/** pressed, refused: nothing was sent to either program, and no run was written */
const still = async (press: () => Promise<unknown>) => { const was = [...asked(), runs()]; await press(); assert.deepEqual([...asked(), runs()], was, 'nothing was sent'); };
async function signIn(provider: string) {
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider })); fs.writeFileSync(path.join(root(provider), 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get(AI)).providers.find((p: any) => p.id === provider).state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  await as('engineer');
}
before(async () => {
  app = await startTestApp(OVER); makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' });
  me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); await signIn('claude'); await signIn('codex');
  fs.writeFileSync(path.join(root('claude'), 'home', 'answer.json'), JSON.stringify(FIRST)); fs.writeFileSync(path.join(root('claude'), 'home', 'answer-ask.json'), JSON.stringify({ answer: 'It counts.' })); fs.writeFileSync(path.join(root('codex'), 'config', 'answer.json'), JSON.stringify(FIRST));
  const a = agentForRole(app.context.db, 'architect')!; start = { provider: 'claude', model: a.model, effort: a.effort };
  const m = claudeCatalog().models.find((x) => x.id !== a.model && x.efforts.includes('low'))!; other = { provider: 'claude', model: m.id, effort: 'low' };
});
after(() => app.stop());

test('the lists are those of the connected programs, and the start value is what the agent version names', async () => {
  const d = ok(await me.get(LISTS)); assert.deepEqual({ provider: d.start.provider, model: d.start.model, effort: d.start.effort }, start); assert.deepEqual(d.projects, {});
  const [c, x] = d.providers; assert.deepEqual([c.id, c.name, c.code, x.id, x.name, x.code], ['claude', 'Claude Code', null, 'codex', 'Codex', null]);
  assert.deepEqual(c.models.map((m: any) => [m.id, m.name, m.efforts]), claudeCatalog().models.map((m) => [m.id, m.name, m.efforts]));
  assert.deepEqual(x.models.map((m: any) => [m.id, m.efforts]), [['gpt-test-big', ['low', 'medium', 'high']], ['gpt-test-small', ['low', 'medium']]], 'a hidden one is not in it');
});
test('the same order to each of the two: the program, the run and the two counts say who answered; agent, version and set stay', async () => {
  const kept = [app.context.db.prepare('SELECT * FROM app_agent_sets').all(), app.context.db.prepare('SELECT * FROM app_agent_versions').all(), app.context.db.prepare('SELECT * FROM app_agent_set_uses').all()];
  const plain = await fresh(), a = await fresh(), b = await fresh(), was = await counts();
  ok(await propose(plain)); assert.equal(claudes().at(-1)![claudes().at(-1)!.indexOf('--model') + 1], start.model);
  ok(await choose(a, other)); ok(await propose(a)); assert.equal(claudes().at(-1)![claudes().at(-1)!.indexOf('--model') + 1], other.model);
  ok(await choose(b, BIG)); ok(await propose(b)); const args = codexes().at(-1)!; assert.ok(args.includes('model="gpt-test-big"') && args.includes('model_reasoning_effort=high'), JSON.stringify(args));
  const now = await counts(); assert.deepEqual([was.claude - now.claude, was.codex - now.codex], [4, 2], 'one call for the draft and one to fill what it lacked, each by the one that was chosen');
  const [p, q, r] = [await last(plain), await last(a), await last(b)].map((x) => ({ source: x.source, row: row(x.run) }));
  for (const [x, want, name] of [[p, start, 'Claude Code'], [q, other, 'Claude Code'], [r, BIG, 'Codex']] as const) {
    assert.deepEqual([x.row.provider, x.row.model, x.row.effort], [want.provider, want.model, want.effort]); assert.deepEqual([x.source.provider, x.source.model, x.source.effort], [name, want.model, want.effort]);
    assert.deepEqual([x.row.agent, x.row.version, x.row.set_version, x.row.evidence], ['architect', p.row.version, p.row.set_version, 'simulated']);
  }
  // one of them reads the draft and is asked
  const flow = await last(a); ok(await me.in(a).post('/api/architect/decide', { run: flow.run, what: 'apply', print: flow.base })); ok(await me.in(a).post('/api/architect/ask', { words: 'What is checked?' })); assert.deepEqual([row((await last(a)).run).model, row((await last(a)).run).effort], [other.model, 'low']);
  assert.deepEqual([app.context.db.prepare('SELECT * FROM app_agent_sets').all(), app.context.db.prepare('SELECT * FROM app_agent_versions').all(), app.context.db.prepare('SELECT * FROM app_agent_set_uses').all()], kept);
  await as('owner'); const seen = ok(await me.get(`/api/owner/agents-runs/${r.row.id}`)); await as('engineer'); assert.deepEqual([seen.provider, seen.model, seen.effort, seen.set], ['codex', BIG.model, 'high', r.row.set_version]);
});
test('what is outside the lists is refused by the server, and what stood before stays', async () => {
  const id = await fresh(); ok(await choose(id, SMALL));
  await still(async () => {
    for (const [body, code, status] of [[{ ...BIG, model: 'gpt-hidden' }, 'chosen_model_gone', 409], [{ ...BIG, model: start.model }, 'chosen_model_gone', 409], [{ ...start, model: 'gpt-test-big' }, 'chosen_model_gone', 409], [{ ...SMALL, effort: 'high' }, 'chosen_effort_gone', 409], [{ ...SMALL, effort: 'x" -c y=1' }, 'chosen_effort_gone', 409],
      [{ ...BIG, provider: 'openai' }, 'choice_not_allowed', 400], [{ ...BIG, provider: '__proto__' }, 'choice_not_allowed', 400], [{ provider: 'codex', model: 'gpt-test-big' }, 'choice_not_allowed', 400], [{ ...BIG, model: ['gpt-test-big'] }, 'choice_not_allowed', 400], [{}, 'choice_not_allowed', 400],
      ...['agent', 'version', 'route', 'way', 'system', 'instructions', 'project', 'by_user', 'operator'].map((k) => [{ ...BIG, [k]: 'x' }, 'choice_not_allowed', 400])] as [object, string, number][]) await no(choose(id, body), code, status);
    // a question names nothing of it, as before
    for (const k of ['provider', 'model', 'effort', 'agent', 'version', 'route', 'way', 'system', 'choice']) { await no(propose(id, { [k]: 'x' }), 'choice_not_allowed', 400); await no(me.in(id).post('/api/architect/ask', { words: 'x', [k]: 'x' }), 'choice_not_allowed', 400); }
  });
  const c = await chosen(id); assert.deepEqual([c.provider, c.model, c.effort], ['codex', SMALL.model, 'low']);
});
test('written into the table by hand, a model or a provider that is not in the lists is refused at the question; nothing else is taken', async () => {
  const id = await fresh(); ok(await choose(id, SMALL)); const set = (k: string, v: string) => app.context.db.prepare(`UPDATE studio_choices SET ${k} = ? WHERE project = ?`).run(v, id);
  set('model', 'gpt-gone'); await still(async () => { const d = await no(propose(id), 'chosen_model_gone'); assert.match(d.error, /no other/i); });
  set('model', SMALL.model); set('effort', 'high'); await still(() => no(propose(id), 'chosen_effort_gone'));
  set('effort', 'low'); ok(await propose(id));
});
test('a chosen one that is used up, or signed out: said, nothing sent, and the other one is not taken. The other project goes on', async () => {
  const x = await fresh(), c = await fresh(); ok(await choose(x, BIG)); const share = app.context.config.realCallShares;
  (app.context.config as any).realCallShares = { ...share, codex: codexes().length }; await still(() => no(propose(x), 'calls_used')); await still(() => no(choose(c, BIG), 'calls_used')); assert.equal(await chosen(c), null);
  const d = ok(await me.get(LISTS)); assert.equal(d.providers[1].code, 'calls_used'); assert.match(d.providers[1].reason, /used/); ok(await propose(c)); (app.context.config as any).realCallShares = share;
  await as('owner'); ok(await me.post(`${AI}/disconnect`, { provider: 'codex' })); await as('engineer');
  await still(() => no(propose(x), 'provider_not_connected')); assert.equal(ok(await me.get(LISTS)).providers[1].code, 'provider_not_connected');
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'codex' })); await as('engineer'); ok(await propose(x));
  // the agent's own provider is away, and the chosen one is not
  await as('owner'); ok(await me.post(`${AI}/disconnect`, { provider: 'claude' })); await as('engineer'); await still(() => no(propose(c), 'provider_not_connected')); ok(await propose(x)); await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'claude' })); await as('engineer');
});
test('the chosen one fails: the run says who was asked, and nobody else is asked after it', async () => {
  const id = await fresh(), file = path.join(root('codex'), 'config', 'answer.json'), good = fs.readFileSync(file); ok(await choose(id, BIG)); fs.writeFileSync(file, 'not an answer'); const was = claudes().length;
  assert.notEqual((await propose(id)).status, 200); fs.writeFileSync(file, good); assert.equal(claudes().length, was);
  const r = app.context.db.prepare('SELECT * FROM agent_runs WHERE project_id = ? ORDER BY at DESC LIMIT 1').get(id) as any; assert.deepEqual([r.state, r.provider, r.model, r.effort], ['failed', 'codex', BIG.model, 'high']);
});
test('in the middle of one press: signed out between two questions, the second is refused; what the harness asks may still be nothing but the version of the set', async () => {
  const id = await fresh(); ok(await choose(id, BIG)); const db = app.context.db, a = agentForRole(db, 'architect')!, u = db.prepare("SELECT id, company_id AS companyId, role FROM users WHERE username = 'builder'").get() as any;
  const at = (address: string) => withOperatorAi(app.context as any, app.context.llm, u, address, id), llm = at('/api/architect/ask'), q = (more: object = {}) => ({ purpose: 'architect', agent: { id: 'architect', version: a.version }, system: 's', prompt: 'p', schema: {}, model: a.model, effort: a.effort, recordKey: '', recordedDir: '', route: { brand: 'claude', way: 'account' }, ...more }) as any;
  await inCompany(u.companyId, async () => {
    const got = await llm.ask(q()); assert.deepEqual([got.brand, got.model, got.effort], ['codex', BIG.model, 'high']); const was = asked(), refused = (p: Promise<unknown>, code: string) => assert.rejects(p, (e: any) => e.code === code || e.more?.code === code || JSON.stringify(e).includes(code));
    await refused(llm.ask(q({ model: BIG.model })), 'choice_not_allowed'); await refused(llm.ask(q({ effort: 'max' })), 'choice_not_allowed'); await refused(llm.ask(q({ agent: { id: 'architect', version: a.version + 90 } })), 'agent_not_in_set'); await refused(llm.ask(q({ agent: { id: 'nobody', version: 1 } })), 'agent_not_in_set'); await refused(llm.ask(q({ agent: undefined })), 'agent_not_in_set');
    connectionOf(app.context).disconnect('codex', u.id); await refused(llm.ask(q()), 'provider_not_connected'); assert.deepEqual(asked(), was, 'nothing went to either of them'); assert.equal((await llm.status({ brand: 'claude', way: 'account' })).ok, false);
  });
  await as('owner'); ok(await me.post(`${AI}/connect`, { provider: 'codex' })); await as('engineer');
});
test('a stopped agent, or one outside the set, is not opened by a choice', async () => {
  const id = await fresh(); ok(await choose(id, BIG)); const db = app.context.db, by = (db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as any).id, v = agentForRole(db, 'architect')!.version;
  const stop = (n: number) => db.prepare("INSERT INTO app_agent_stops (agent, version, stopped, why, by_user, at) VALUES ('architect', ?, ?, 'test', ?, ?)").run(v, n, by, new Date().toISOString());
  stop(1); await still(() => no(propose(id), 'agent_stopped')); stop(0); ok(await propose(id));
});
test('only the operator, only in a project they own, only where the Architect is asked', async () => {
  const id = await fresh(), w = await app.login('builder2'), theirs = await fresh(w), c = await app.login('clinic-builder');
  await no(w.get(LISTS), 'not_operator', 403); await no(choose(theirs, BIG, w), 'not_operator', 403); assert.ok([403, 404].includes((await choose(id, BIG, w)).status)); assert.ok([403, 404].includes((await choose(id, BIG, c)).status));
  assert.ok([403, 404].includes((await choose(theirs, BIG)).status)); await as('owner'); assert.ok([403, 404].includes((await choose(id, BIG)).status)); await as('engineer'); assert.equal(await chosen(id), null);
  // given to somebody else: the choice made for it is not the operator's to use any more
  ok(await choose(id, BIG)); const db = app.context.db, mine = (db.prepare('SELECT owner_id AS o FROM projects WHERE id = ?').get(id) as any).o; db.prepare('UPDATE projects SET owner_id = (SELECT id FROM users WHERE username = ?) WHERE id = ?').run('builder2', id); assert.equal(await chosen(id), null); await no(choose(id, SMALL), 'choice_not_yours', 403); db.prepare('UPDATE projects SET owner_id = ? WHERE id = ?').run(mine, id); assert.ok(await chosen(id));
  // another address of the Architect goes on with what the version names
  const before = asked(); await me.in(id).post('/api/architect/draft', { brief: 'Headline checker: 1 to 60 characters PASS, else FAIL' }); assert.equal(codexes().length, before[1], 'Codex was not asked at the old address');
});
test('kept by the server with who and when, and gone with the project', async () => {
  const id = await fresh(), gone = await fresh(); ok(await choose(id, other)); ok(await choose(gone, SMALL)); ok(await me.post(`/api/studio/projects/${gone}/archive`, {}));
  const look = ok(await me.get(`/api/studio/projects/${gone}/delete`)); ok(await me.post(`/api/studio/projects/${gone}/delete`, { name: 'Chosen', print: look.print })); assert.equal((app.context.db.prepare('SELECT COUNT(*) AS n FROM studio_choices WHERE project = ?').get(gone) as any).n, 0);
  const r = app.context.db.prepare('SELECT * FROM studio_choices WHERE project = ?').get(id) as any; assert.deepEqual([r.provider, r.model, r.effort], [other.provider, other.model, other.effort]); assert.ok(r.at && r.by_user);
  for (const k of ['chosen_model_gone', 'chosen_effort_gone'] as const) assert.match((REASONS as any)[k], /Nothing was sent/);
});
