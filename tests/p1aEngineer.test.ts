// Engineering over MCP, through the real bridge (mcp.ts) and a scripted client: the demo of the plan, and every way that must be refused. No AI is asked.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import path from 'node:path';
import readline from 'node:readline';
import { after, before, test } from 'node:test';
import { startTestApp, Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>, n = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, rid = () => `request-${String(++n).padStart(4, '0')}`;
export function bridge(url: string, key: string, name = 'claude-code') {
  const p = spawn(process.execPath, [path.join(import.meta.dirname, '..', 'mcp.ts')], { env: { PATH: process.env.PATH, DOTLINE_URL: url, DOTLINE_MCP_KEY: key }, stdio: ['pipe', 'pipe', 'inherit'] }), waits = new Map<number, (x: any) => void>(); let id = 0;
  readline.createInterface({ input: p.stdout }).on('line', (l) => { const m = JSON.parse(l); waits.get(m.id)?.(m); });
  const ask = (method: string, params: object = {}): Promise<any> => new Promise((done) => { waits.set(++id, done); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  return { hello: () => ask('initialize', { protocolVersion: '2025-06-18', clientInfo: { name, version: '9.9' } }), tools: async () => (await ask('tools/list')).result.tools as any[], call: async (tool: string, args: object = {}) => { const { result } = await ask('tools/call', { name: tool, arguments: args }); let data: any; try { data = JSON.parse(result.content[0].text); } catch { data = { text: result.content[0].text }; } return { bad: result.isError === true, ...data }; }, stop: () => p.kill() };
}
const made = async (body: object) => ok(await me.post('/api/my/connections', { client: 'claude', ...body })), rule = async (who: ReturnType<typeof bridge>, tool: string, args: object) => { const r = await who.call(tool, args); assert.equal(r.bad, true, JSON.stringify(r).slice(0, 300)); return r.refused; };
const graph = (max: number) => ({ summary: 'Checks the length of a caption.', steps: [{ name: 'Short enough', kind: 'check', from: 'field:Caption', rules: [{ rule: 'length', max }], fails: 'stop' }, { name: 'Date', kind: 'tool', tool: 'today', put: 'facts' }], outputs: [{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:Caption' }, { id: 'date', name: 'Date', kind: 'text', from: 'fact:วันที่' }], fields: [{ name: 'Caption', kind: 'long', must: true }], cases: [{ name: '100 is allowed', given: ['x'.repeat(100)], must: ['xxx'], never: [], want: 'pass' }, { name: '101 is stopped', given: ['x'.repeat(101)], must: [], never: [], want: 'reject' }] });
const world = async (p: string) => ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p), apply = async (p: string, run: string, base: string) => { me.project = p; return ok(await me.post('/api/architect/decide', { what: 'apply', run, print: base })); };
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); });
after(async () => { ai?.stop(); await app.stop(); });

const done = async (project: string, args: object) => { const r = await ai.call('test_start', { project, request_id: rid(), max_calls: 0, ...args }); assert.equal(r.status, 'started', JSON.stringify(r)); for (let i = 0; i < 200; i += 1) { const x = await ai.call('test_result', { project, run: r.run }); if (x.status !== 'running') return x; await new Promise((y) => { setTimeout(y, 20); }); } return assert.fail('it did not end'); };
let p = '', revision = '', ids: string[] = [];
test('the demo: connect, create, V1 fails 101, propose, a person applies, V2 passes, compare, restore; every run keeps its version', async () => {
  const c = await made({ engineering: true, projects: 'all' }); ai = bridge(app.url, c.key); assert.equal(ok(await me.get('/api/my/connections')).connections[0].state, 'waiting');
  const hello = await ai.hello(); assert.match(hello.result.instructions, /Engineering/); assert.equal(ok(await me.get('/api/my/connections')).connections[0].state, 'waiting', 'a handshake alone is no connection');
  const tools = (await ai.tools()).map((t) => t.name); assert.equal(tools.length, 13); assert.ok(!tools.some((t) => /apply|approve|decide|job_|brain_/.test(t)), tools.join());
  await ai.call('project_list'); const row = ok(await me.get('/api/my/connections')).connections[0]; assert.deepEqual([row.state, row.last.client, row.engineering, row.execution, row.brain], ['connected', 'claude-code', true, false, false]); assert.ok(!JSON.stringify(ok(await me.get('/api/my/connections'))).includes(c.key));
  const made1 = await ai.call('workflow_create', { name: 'Captions', goal: 'Captions of at most 120 characters', workflow: graph(120), request_id: 'create-0001' }); assert.equal(made1.status, 'created', JSON.stringify(made1)); p = made1.project; revision = made1.revision;
  const again = await ai.call('workflow_create', { name: 'Captions', goal: 'Captions of at most 120 characters', workflow: graph(120), request_id: 'create-0001' }); assert.deepEqual([again.project, again.repeated], [p, true]); assert.equal(await rule(ai, 'workflow_create', { name: 'Other', workflow: graph(120), request_id: 'create-0001' }), 'REQUEST_REUSED');
  const g = await ai.call('project_read', { project: p, part: 'graph' }); assert.deepEqual(g.steps.map((x: any) => x.name), ['Short enough', 'Date']); ids = g.cases.slice(0, 2).map((x: any) => x.id); assert.equal((await world(p)).thread.at(-1).via, 'Claude Code (claude-code 9.9)');
  const v1 = await ai.call('version_save', { project: p, base_revision: revision, note: 'At most 120', request_id: rid() }); assert.deepEqual([v1.status, v1.version], ['saved', 'V1'], JSON.stringify(v1));
  const a = await done(p, { version: 1, cases: ids }); assert.deepEqual([a.ran, a.passed, a.of, a.cases.map((x: any) => x.result)], ['V1', 1, 2, ['pass', 'fail']], JSON.stringify(a));
  const markWas = (await world(p)).mark;
  const short = g.steps[0].id, change = { project: p, base_revision: revision, request_id: 'propose-0001', summary: 'At most 100 characters', changes: [{ op: 'change-step', target: short, step: { rules: [{ rule: 'length', max: 100 }] } }] };
  const files = JSON.stringify((await world(p)).draft), prop = await ai.call('workflow_propose', change); assert.equal(prop.status, 'waits_for_apply', JSON.stringify(prop)); assert.equal(JSON.stringify((await world(p)).draft), files, 'a proposal writes nothing of the draft'); assert.ok(prop.diff.steps.changed.some((x: any) => x.id === short)); assert.equal((await ai.call('workflow_propose', change)).proposal, prop.proposal);
  assert.equal(await rule(ai, 'version_save', { project: p, base_revision: revision, note: 'too early', request_id: rid() }), 'APPROVAL_REQUIRED');
  const seen = (x: any) => ok(x).mark, markNow = seen(await me.get(`/api/studio/projects/${p}/doing`)); assert.ok(markNow); assert.equal(markNow, (await world(p)).mark, 'an open page asks /doing and knows by its mark that something came from outside'); assert.notEqual(markNow, markWas);
  await apply(p, prop.proposal, revision); const st = await ai.call('workflow_proposal', { project: p, proposal: prop.proposal }); assert.equal(st.status, 'applied'); assert.equal(await rule(ai, 'workflow_propose', { ...change, request_id: rid() }), 'STALE_REVISION'); const rev2 = st.revision;
  assert.equal((await ai.call('version_save', { project: p, base_revision: rev2, note: 'At most 100', request_id: rid() })).version, 'V2');
  const b = await done(p, { version: 2, cases: ids }); assert.deepEqual([b.ran, b.passed], ['V2', 2], JSON.stringify(b));
  const cmp = await ai.call('test_compare', { project: p, from: a.run, to: b.run }); assert.deepEqual([cmp.comparable, cmp.cases.map((x: any) => x.outcome)], [true, ['same', 'now_passes']], JSON.stringify(cmp));
  const back = await ai.call('version_restore', { project: p, base_revision: rev2, version: 1, request_id: rid() }); assert.equal((await world(p)).print, rev2); await apply(p, back.proposal, rev2); const l = await ai.call('version_list', { project: p }); assert.deepEqual([l.draft_is, l.versions.length, l.revision], ['V1', 2, revision]); revision = l.revision;
  assert.deepEqual([(await ai.call('test_result', { project: p, run: a.run })).ran, (await ai.call('test_result', { project: p, run: b.run })).ran], ['V1', 'V2']);
  const one = await done(p, { step: { id: short, input: { [g.fields[0].id]: 'x'.repeat(121) }, expect: 'reject' } }); assert.equal(one.passed, 1);
});
test('what is refused, each with its typed error', async () => {
  const chg = (more: object) => ({ project: p, base_revision: revision, request_id: rid(), summary: 'x', changes: [{ op: 'remove-step', target: 'nope' }], ...more });
  assert.equal(await rule(ai, 'project_read', {}), 'PROJECT_REQUIRED'); assert.equal(await rule(ai, 'project_read', { project: 'no-such' }), 'PROJECT_NOT_FOUND');
  const other = (await app.login('clinic-builder')) as Client, foreign = ok(await other.post('/api/projects', { name: 'Theirs', about: '', from: 'draft' })).id; assert.equal(await rule(ai, 'project_read', { project: foreign }), 'PROJECT_NOT_FOUND', 'the same answer as for one that is not there');
  assert.equal(await rule(ai, 'workflow_propose', chg({ base_revision: 'old' })), 'STALE_REVISION'); assert.equal(await rule(ai, 'workflow_propose', chg({})), 'INVALID_GRAPH');
  assert.equal(await rule(ai, 'workflow_propose', chg({ changes: [{ op: 'add-step', step: { name: 'Look', kind: 'tool', tool: 'compare-numbers', with: [{ input: 'left', from: 'field:Nowhere' }, { input: 'right', from: 'answer:nobody' }] } }] })), 'INVALID_GRAPH');
  for (const t of ['workflow_apply', 'approve', 'proposal_apply']) assert.equal(await rule(ai, t, { project: p }), 'unknown_tool'); const { run } = await ai.call('test_start', { project: p, request_id: rid(), max_calls: 0 }); assert.ok(run); assert.equal(await rule(ai, 'test_result', { project: p, run, approve: true }), 'BAD_INPUT');
  const { key: k1 } = await made({ execution: true, projects: 'all' }), exec = bridge(app.url, k1); assert.ok(!(await exec.tools()).some((t) => /^(project|workflow|test|version)_/.test(t.name))); assert.equal(await rule(exec, 'workflow_propose', chg({})), 'SCOPE_DENIED'); assert.equal(await rule(exec, 'project_read', { project: p }), 'SCOPE_DENIED'); assert.equal((await exec.call('apps_list')).bad, false); exec.stop();
  const old = ok(await me.post('/api/my/mcp-keys', { label: 'old' })), o = bridge(app.url, old.key), names = (await o.tools()).map((t) => t.name); assert.deepEqual(names, ['apps_list', 'job_start', 'step_next', 'step_submit', 'job_answer', 'job_status', 'job_result', 'file_slot', 'job_files', 'brain_search', 'brain_read', 'brain_map']); assert.equal(await rule(o, 'project_list', {}), 'SCOPE_DENIED'); o.stop();
  me.project = p; ok(await me.post('/api/project-skills', { name: 'Short answers', text: 'Answer in one sentence.', steps: ['s1'] })); const reads = bridge(app.url, (await made({ engineering: true, brain: true, projects: [p] })).key); await reads.hello(); const lib = await reads.call('project_read', { project: p, part: 'brain' }); assert.ok(lib.rows.some((x: any) => x.skill === 'Short answers' && x.text === 'Answer in one sentence.'), JSON.stringify(lib).slice(0, 600)); reads.stop();
  const one = await made({ engineering: true, projects: [p] }), narrow = bridge(app.url, one.key); await narrow.hello(); assert.deepEqual((await narrow.call('project_list')).projects.map((x: any) => x.project), [p]); assert.equal(await rule(narrow, 'project_read', { project: p, part: 'brain' }), 'SCOPE_DENIED');
  const mine = (await narrow.call('workflow_create', { name: 'Second', workflow: graph(50), request_id: rid() })).project; assert.deepEqual((await narrow.call('project_list')).projects.map((x: any) => x.project).sort(), [p, mine].sort()); const third = (await ai.call('workflow_create', { name: 'Third', workflow: graph(50), request_id: rid() })).project; assert.equal(await rule(narrow, 'project_read', { project: third }), 'SCOPE_DENIED');
  app.context.db.prepare('UPDATE mcp_keys SET expires_at = ? WHERE id = ?').run('2020-01-01T00:00:00Z', one.id); assert.equal(await rule(narrow, 'project_list', {}), 'key_expired'); narrow.stop();
  const two = await made({ engineering: true, projects: 'all' }), r = bridge(app.url, two.key); assert.equal((await r.call('project_list')).bad, false); ok(await me.post(`/api/my/mcp-keys/${two.id}/revoke`)); assert.equal(await rule(r, 'project_list', {}), 'key_revoked'); r.stop();
  const audit = app.context.db.prepare("SELECT arguments, app, rule FROM mcp_calls WHERE tool = 'workflow_create' AND ok = 1 LIMIT 1").get() as any; assert.equal(audit.app, p); assert.deepEqual(Object.keys(JSON.parse(audit.arguments)), ['request_id']);
});
test('an estimate above the calls that were allowed starts nothing; a changed expectation waits for a person', async () => {
  const g = { ...graph(100), steps: [{ name: 'Write', kind: 'ai', orders: 'Write a caption.' }, ...graph(100).steps] }, q = (await ai.call('workflow_create', { name: 'With AI', workflow: g, request_id: rid() })); assert.equal(q.status, 'created', JSON.stringify(q));
  const r = await ai.call('test_start', { project: q.project, request_id: rid(), max_calls: 0 }); assert.equal(r.refused, 'OVER_BUDGET', JSON.stringify(r)); assert.ok(r.details.estimate > 0); assert.equal((await world(q.project)).tests.length, 0);
  const w = await world(p), c = await ai.call('workflow_propose', { project: p, base_revision: w.print, request_id: rid(), summary: 'Expect less', changes: [{ op: 'change-case', target: ids[1], case: { want: 'pass', must: ['x'] } }] }); assert.equal(c.for_a_person?.length, 1, JSON.stringify(c)); await apply(p, c.proposal, w.print); assert.equal((await world(p)).draft.cases.find((x: any) => x.id === ids[1]).want, 'reject', 'without the tick the expectation stays');
});

test('a refusal says in English what would work, and the example of workflow_create is one that works', async () => {
  const c = await made({ engineering: true, projects: 'all' }), out = bridge(app.url, c.key); await out.hello();
  const tool = (await out.tools()).find((t) => t.name === 'workflow_create'), example = JSON.parse(/EXAMPLE (\{.*\})$/s.exec(tool.description)![1]); assert.match(tool.description, /cases belong in/i);
  const m = await out.call('workflow_create', { ...example, request_id: rid() }); assert.deepEqual([m.status, m.valid], ['created', true], JSON.stringify(m)); const g = await out.call('project_read', { project: m.project, part: 'graph' });
  const start = await out.call('test_start', { project: m.project, max_calls: 0, request_id: rid() }); let r: any; for (let i = 0; i < 200; i += 1) { r = await out.call('test_result', { project: m.project, run: start.run }); if (r.status !== 'running') break; await new Promise((y) => { setTimeout(y, 20); }); } assert.equal(r.verdict, 'pass', JSON.stringify(r)); assert.ok(r.of >= 2);
  const whole = await out.call('test_result', { project: m.project, run: start.run, case: g.cases[0].id }); assert.match(whole.cases[0].output, /Fresh tea[\s\S]*\d{4}/, 'the caption and the date, as they were judged'); assert.equal(whole.cases[0].output_is, 'result');
  const tools = await out.call('project_read', { project: m.project, part: 'tools' }); assert.deepEqual(tools.tools.find((t: any) => t.id === 'today').gives, ['fact:วันที่', 'fact:วัน', 'fact:เวลา']);
  const ask = async (changes: object[]) => { const x = await out.call('workflow_propose', { project: m.project, base_revision: m.revision, request_id: rid(), summary: 'x', changes }); assert.equal(x.refused, 'INVALID_GRAPH', JSON.stringify(x)); return x.details; };
  const day = g.steps.find((x: any) => x.kind === 'tool'), outputs = (from: string) => [{ op: 'outputs', outputs: [{ id: 'date', name: 'Date', kind: 'text', from }] }];
  for (const from of [`answer:${day.id}`, 'fact:today_date', 'fact:today', '']) { const d = await ask(outputs(from)), fix = d.errors[0].fix; assert.match(fix, /fact:วันที่/, `${from}: ${JSON.stringify(d)}`); assert.match(fix, /field:Caption/); assert.doesNotMatch(fix, /undefined/); }
  assert.match((await ask([{ op: 'add-step', step: { name: 'Look', kind: 'tool', tool: 'compare-numbers', with: [{ input: 'left', from: 'field:Nowhere' }, { input: 'right', from: 'text:3' }] } }])).errors[0].fix, /field:Caption/);
  assert.match((await ask([{ op: 'add-case', case: { name: 'Fine', given: ['Tea'] } }])).changes[0].fix, /"must"/);
  assert.match((await ask([{ op: 'remove-step', target: 'nope' }])).changes[0].fix, new RegExp(day.id)); assert.match((await ask([{ op: 'change-case', target: 'nope', case: {} }])).fix, new RegExp(g.cases[0].id));
  out.stop();
});
