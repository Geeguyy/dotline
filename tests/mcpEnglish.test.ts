// What dotline itself says over MCP is English. The words of a person, and the names a workflow reads a fact by, stay as they are.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp, Client } from './helpers.ts';
import { bridge, ownerClient } from './p1aHelp.ts';
import { McpRefusal } from '../server/capability/refuse.ts';

const THAI = /[\u0E00-\u0E7F]/, FACTS = /fact:(?:วันที่|วัน|เวลา|ผลเทียบ)/g;
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>, n = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; }, rid = () => `english-${String(++n).padStart(4, '0')}`;
const thaiIn = (x: any): string[] => [...new Set((JSON.stringify(x, null, 1).replace(FACTS, '').split('\n')).filter((l) => THAI.test(l)).map((l) => l.trim().slice(0, 200)))];
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); app.context.db.exec("UPDATE users SET lang = 'en'"); }); // as the first setup leaves it
after(async () => { ai?.stop(); await app.stop(); });
test('every engineering answer about an English project is English', async () => {
  const c = ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, brain: true, projects: 'all' })); ai = bridge(app.url, c.key);
  const said: Record<string, any> = { hello: await ai.hello(), tools: await ai.tools() }, keep = async (as: string, tool: string, args: object = {}) => (said[as] = await ai.call(tool, args));
  const steps = [{ name: 'Short enough', kind: 'check', from: 'field:Caption', rules: [{ rule: 'length', max: 20 }, { rule: 'contains', words: ['tea'] }], fails: 'stop' }, { name: 'Date', kind: 'tool', tool: 'today', put: 'facts' }];
  const p = (await keep('create', 'workflow_create', { name: 'Captions', goal: 'Short captions', request_id: rid(), workflow: { summary: 'Checks a caption.', steps, fields: [{ name: 'Caption', kind: 'long', must: true }], outputs: [{ id: 'caption', name: 'Caption', kind: 'text', from: 'field:Caption' }, { id: 'date', name: 'Date', kind: 'text', from: 'fact:วันที่' }],
    cases: [{ name: 'Passes', given: ['Fresh tea'], must: ['Fresh tea'], want: 'pass' }, { name: 'Stopped', given: ['Fresh tea for everybody, every day'], must: [], want: 'reject' }, { name: 'Lacks a word', given: ['Fresh tea'], must: ['coffee'], want: 'pass' }] } })).project; assert.ok(p, JSON.stringify(said.create));
  for (const part of ['summary', 'graph', 'cases', 'runs', 'tools', 'brain']) await keep(`read ${part}`, 'project_read', { project: p, part });
  const base_revision = said['read summary'].revision; await keep('validate', 'workflow_validate', { project: p }); await keep('save', 'version_save', { project: p, base_revision, request_id: rid(), note: 'First' });
  const { run } = await keep('start', 'test_start', { project: p, request_id: rid(), max_calls: 0 }); for (let i = 0; i < 200; i += 1) { if ((await keep('result', 'test_result', { project: p, run })).status !== 'running') break; await new Promise((y) => { setTimeout(y, 20); }); }
  assert.equal(said.result.status, 'done'); for (const x of said.result.cases) await keep(`case ${x.name}`, 'test_result', { project: p, run, case: x.id }); assert.match(JSON.stringify(said.result), /more than 20|coffee/);
  await keep('compare', 'test_compare', { project: p, from: run, to: run }); await keep('propose', 'workflow_propose', { project: p, base_revision, request_id: rid(), summary: 'Shorter', changes: [{ op: 'change-step', target: said['read graph'].steps[0].id, step: { rules: [{ rule: 'length', max: 10 }] } }, { op: 'change-case', target: said['read cases'].rows[0].id, case: { must: ['tea'] } }] }); assert.ok(said.propose.for_a_person?.length, JSON.stringify(said.propose).slice(0, 600)); await keep('versions', 'version_list', { project: p }); await keep('version', 'version_read', { project: p, version: 1 }); await keep('version diff', 'version_read', { project: p, version: 1, compare_to: 'draft' });
  await keep('refused', 'test_start', { project: p, request_id: rid(), max_calls: 0, cases: ['no-such'] }); await keep('refused graph', 'workflow_propose', { project: p, base_revision, request_id: rid(), summary: 'x', changes: [{ op: 'add-step', step: { name: 'Look', kind: 'tool', tool: 'compare-numbers', with: [{ input: 'left', from: 'field:Nowhere' }] } }] });
  for (const [k, change] of Object.entries({ 'no step': { op: 'change-step', target: 's99', step: { name: 'x' } }, 'no input': { op: 'remove-field', target: 'nope' }, 'no case': { op: 'remove-case', target: 'C-99' }, 'bad case': { op: 'add-case', case: { name: '' } }, 'bad step': { op: 'add-step', step: { name: 'x', kind: 'tool', tool: 'nope' } }, 'no such change': { op: 'burn' } })) await keep(k, 'workflow_propose', { project: p, base_revision, request_id: rid(), summary: 'x', changes: [change] });
  assert.equal(said['no step'].bad, true); assert.match(JSON.stringify(said['no step']), /there is no step/);
  await keep('half a workflow', 'workflow_create', { name: 'Half', goal: 'x', request_id: rid(), workflow: { summary: 'x', steps: [{ name: 'A', kind: 'dance' }, { name: 'B', kind: 'check', rules: [] }], fields: [{ name: '' }], outputs: [{ id: 'X Y', name: 'Out', kind: 'odd', from: 'nowhere' }], cases: [{ name: '' }] } });
  await keep('no tool', 'workflow_apply', { project: p });
  assert.deepEqual(Object.entries(said).map(([k, x]) => [k, thaiIn(x)]).filter(([, x]) => x!.length), []);
});
test('a tool of the app that could not do its part says why in English', async () => {
  const made = async (name: string, step: object, given: string) => { const r = await ai.call('workflow_create', { name, goal: 'x', request_id: rid(), workflow: { summary: 'x', steps: [{ name: 'Look', kind: 'tool', put: 'facts', fails: 'stop', ...step }], fields: [{ name: 'Text', kind: 'long', must: true }], outputs: [{ id: 'text', name: 'Text', kind: 'text', from: 'field:Text' }], cases: [{ name: 'One', given: [given], must: [given], want: 'pass' }] } }); assert.ok(r.project, JSON.stringify(r).slice(0, 700));
    const { run } = await ai.call('test_start', { project: r.project, request_id: rid(), max_calls: 0 }); let end: any; for (let i = 0; i < 200; i += 1) { end = await ai.call('test_result', { project: r.project, run }); if (end.status !== 'running') break; await new Promise((y) => { setTimeout(y, 20); }); } assert.deepEqual(thaiIn(await ai.call('test_result', { project: r.project, run, case: end.cases[0].id })), []); return end.cases.map((c: any) => c.why).join(); };
  assert.match(await made('Compare', { tool: 'compare-numbers', settings: { how: '<=' }, with: [{ input: 'left', from: 'field:Text' }, { input: 'right', from: 'text:10' }] }, '50'), /50 is not at most 10/);
  assert.match(await made('Table', { tool: 'table-lookup', settings: { table: 'Code,Price\nA1,500', key: 'Code' }, with: [{ input: 'value', from: 'field:Text' }] }, 'B2'), /Not in the table/);
  const no = await ai.call('workflow_create', { name: 'Gone', goal: 'x', request_id: rid(), workflow: { summary: 'x', steps: [{ name: 'Look', kind: 'tool', tool: 'extract', with: [{ input: 'text', from: 'field:Text' }] }], fields: [{ name: 'Text', kind: 'long' }], outputs: [{ id: 'text', name: 'Text', kind: 'text', from: 'field:Text' }], cases: [] } });
  assert.equal(no.bad, true); assert.deepEqual(thaiIn(no), []); assert.match(JSON.stringify(no), /names a tool that is not here/);
});
test('what a draft still lacks is told in English where a test or a version asks for it', async () => {
  const made = await ai.call('workflow_create', { name: 'Lacks', goal: 'x', request_id: rid(), workflow: { summary: 'x', steps: [{ name: 'Measure', kind: 'tool', tool: 'wanted:measure', with: [{ input: 'text', from: 'field:Text' }], put: 'facts', fails: 'stop' }], fields: [{ name: 'Text', kind: 'long', must: true }], outputs: [{ id: 'text', name: 'Text', kind: 'text', from: 'field:Text' }], cases: [{ name: 'One', given: ['x'], must: ['x'], want: 'pass' }],
    wanted: [{ id: 'measure', name: 'Measure a text', what: 'Counts the words', inputs: [{ id: 'text', name: 'Text', kind: 'text', must: true }], outputs: [{ id: 'words', name: 'Words', kind: 'number' }] }] } }); assert.ok(made.project, JSON.stringify(made).slice(0, 900));
  const project = made.project, base_revision = (await ai.call('project_read', { project })).revision, no = await ai.call('test_start', { project, request_id: rid(), max_calls: 0 }), kept = await ai.call('version_save', { project, base_revision, request_id: rid(), note: 'First' }), read = await ai.call('version_read', { project, version: 1 }), again = await ai.call('test_start', { project, version: 1, request_id: rid(), max_calls: 0 });
  assert.equal(no.refused, 'MISSING_CAPABILITY', JSON.stringify(no)); for (const [name, x, rows] of [['test_start', no, no.details?.lacks], ['version_save', kept, kept.missing], ['version_read', read, read.missing], ['test_start V1', again, again.details?.lacks]] as const) { assert.ok(rows?.length, `${name}: ${JSON.stringify(x).slice(0, 500)}`); assert.deepEqual(thaiIn(x), [], name); assert.match(rows[0].words, /^Step “Measure”: /, name); }
  // a draft that was broken by hand
  const flow = path.join(app.context.projects().find((p: any) => p.id === project)!.dir, 'draft', 'flow.json'), now = JSON.parse(fs.readFileSync(flow, 'utf8')); fs.writeFileSync(flow, JSON.stringify({ ...now, steps: [{ id: 'c', name: 'Look', kind: 'check', who: 'code', from: 'answer:gone', check: [{ rule: 'length', max: 9 }], onFail: { do: 'stop' } }] }));
  const broken = await ai.call('version_save', { project, base_revision: (await ai.call('project_read', { project })).revision, request_id: rid(), note: 'Broken' }); assert.equal(broken.refused, 'INVALID_GRAPH', JSON.stringify(broken)); assert.ok(broken.details?.wrong?.length, JSON.stringify(broken)); assert.deepEqual(thaiIn(broken), []);
});
test('a refusal keeps the name a person gave, in any language; a Thai refusal of the app is said in English', () => {
  assert.equal(new McpRefusal('app_closed', '“ตอบลูกค้า” takes no new jobs now.').message, '“ตอบลูกค้า” takes no new jobs now.'); assert.equal(new McpRefusal('not_found', 'ไม่พบโปรเจกต์นี้').message, 'There is no such project here.'); assert.equal(new McpRefusal('app_closed', 'คำที่ไม่มีใครรู้จัก').message.match(THAI), null);
});
test('Brain, a wrong key, and an app that is closed answer in English, and a fresh app hands out no notes of its own', async () => {
  const map = await ai.call('brain_map'); assert.doesNotMatch(map.text, /system/); for (const [tool, args] of [['brain_search', { query: 'pizza' }], ['brain_read', { project: 'nope', note: 'x' }], ['brain_search', {}], ['brain_read', { project: 'system', note: 'x' }]] as const) { const r = await ai.call(tool, args); assert.ok(r.text ?? r.tell_the_person); assert.deepEqual(thaiIn(r), [], tool); }
  const wrong = bridge(app.url, 'dl_wrong'), w = await wrong.call('project_list'); wrong.stop(); assert.equal(w.bad, true); assert.deepEqual(thaiIn(w), []);
  const made = ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })).key;
  const { key, id } = ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })); assert.ok(id, 'the key has an id'); { ok(await me.post(`/api/my/mcp-keys/${id}/revoke`, {})); const gone = bridge(app.url, key), g = await gone.call('project_list'); gone.stop(); assert.equal(g.bad, true); assert.deepEqual(thaiIn(g), []); }
  const big = bridge(app.url, made), long = await big.call('brain_search', { query: 'x'.repeat(9_000_000) }); big.stop(); assert.equal(long.bad, true); assert.match(long.text, /too long/);
  const shut = bridge('http://127.0.0.1:9', 'any-key'), s = await shut.call('project_list'); shut.stop(); assert.equal(s.bad, true); assert.match(s.text, /not be reached|not reach/i); assert.deepEqual(thaiIn(s), []);
});
test('an address with nothing behind it is told in English', async () => { const r = await fetch(`${app.url}/nothing-here.txt`); assert.equal(r.status, 404); assert.equal(await r.text(), 'Page not found'); });
