// P1-B, part A: a person's own AI builds in a project that is there and empty; lines go with their step; who proposes is named. Through the real bridge with a scripted client. No AI is asked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { clientName, seenAs, UNKNOWN_CLIENT } from '../server/clientName.ts';
import { startTestApp, Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';
import { bridge, graph } from './p1bHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>, n = 0;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; }, rid = () => `request-${String(++n).padStart(4, '0')}`, THAI = /[\u0E00-\u0E7F]/;
const world = async (p: string) => ok(await me.get('/api/studio/world')).projects.find((x: any) => x.id === p), blank = async (name: string): Promise<string> => ok(await me.post('/api/projects', { name, about: '', from: 'draft' })).id;
const build = (project: string, base_revision: string, more: object = {}) => ai.call('workflow_propose', { project, base_revision, request_id: rid(), summary: 'The first build', goal: 'Captions of at most 60 characters', workflow: graph(60), ...more });
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); const { key } = ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })); ai = bridge(app.url, key); await ai.hello(); });
after(async () => { ai?.stop(); await app.stop(); });

test('a first build in a blank project is saved at once in that project, by the checks of workflow_create', async () => {
  const p = await blank('Empty one'), all = ok(await me.get('/api/studio/world')).projects.length, rev = (await ai.call('project_read', { project: p })).revision;
  const stale = await build(p, 'older'); assert.equal(stale.refused, 'STALE_REVISION');
  const none = await build(p, rev, { workflow: undefined, changes: [{ op: 'add-step', step: { name: 'x', kind: 'tool', tool: 'today' } }] }); assert.equal(none.refused, 'BAD_INPUT'); assert.match(none.message, /"workflow"/);
  const bad = await build(p, rev, { workflow: { ...graph(60), outputs: [{ id: 'date', name: 'Date', kind: 'text', from: 'fact:nothing' }] } }); assert.equal(bad.refused, 'INVALID_GRAPH'); assert.match(bad.details.errors[0].fix, /fact:/); assert.equal((await world(p)).draft.steps.length, 0, 'a refused build leaves nothing');
  const id = rid(), made = await build(p, rev, { request_id: id }); assert.deepEqual([made.status, made.project, made.valid], ['created', p, true], JSON.stringify(made)); assert.equal((await build(p, rev, { request_id: id })).repeated, true);
  const w = await world(p); assert.deepEqual([w.draft.steps.length, w.draft.fields.length, w.draft.outputs.length, w.draft.cases.length >= 2, w.goal], [2, 1, 2, true, 'Captions of at most 60 characters']); assert.equal(ok(await me.get('/api/studio/world')).projects.length, all, 'no second project');
  const more = await build(p, made.revision); assert.equal(more.refused, 'NOT_ALLOWED');
  assert.equal((await build(p, made.revision, { workflow: undefined, goal: undefined, changes: [{ op: 'change-step', target: w.draft.steps[0].id, step: { rules: [{ rule: 'length', max: 80 }] } }] })).status, 'waits_for_apply');
});
test('where something was saved before, a first build waits for Apply', async () => {
  const p = await blank('Was edited'), rev = (await ai.call('project_read', { project: p })).revision; app.context.db.prepare("INSERT INTO studio_edits (mark, project, by_user, at, sort, label, before, after, before_seen, after_seen) SELECT 'm', ?, id, 'x', 'draft', 'x', '{}', '{}', 'a', 'b' FROM users LIMIT 1").run(p);
  const made = await build(p, rev); assert.equal(made.status, 'waits_for_apply', JSON.stringify(made)); assert.equal((await world(p)).draft.steps.length, 0);
  me.project = p; ok(await me.post('/api/architect/decide', { what: 'apply', run: made.proposal, print: made.base_revision })); const w = await world(p); assert.deepEqual([w.draft.steps.length, w.goal], [2, 'Captions of at most 60 characters']);
});
test('a line of the canvas goes with its step; what holds a step is named with the way out', async () => {
  const p = await blank('Lines'), first = await build(p, (await ai.call('project_read', { project: p })).revision), w = await world(p), [a, b] = w.draft.steps.map((s: any) => s.id); assert.equal(first.status, 'created');
  const save = async (canvas: object) => { const now = await world(p); me.project = p; ok(await me.post('/api/studio/canvas', { base: now.print, canvas: { ...now.canvas, ...canvas } })); return (await world(p)).print; };
  const rev = await save({ lines: [{ from: a, to: b }] });
  const gone = { op: 'remove-step', target: b }, outs = { op: 'outputs', outputs: [{ id: 'caption', name: 'Caption', kind: 'text', from: w.draft.outputs[0].from }] }, cut = await build(p, rev, { workflow: undefined, goal: undefined, changes: [gone, outs] }); assert.equal(cut.status, 'waits_for_apply', JSON.stringify(cut));
  me.project = p; ok(await me.post('/api/architect/decide', { what: 'apply', run: cut.proposal, print: rev })); const after = await world(p); assert.deepEqual([after.draft.steps.length, after.canvas.lines], [1, []]);
  const rev2 = await save({ groups: [{ id: 'g1', kind: 'phase', label: 'Checks', nodes: [a] }] });
  const held = await build(p, rev2, { workflow: undefined, goal: undefined, changes: [{ op: 'add-step', step: { name: 'Day', kind: 'tool', tool: 'today' } }, { op: 'remove-step', target: a }] }); assert.equal(held.refused, 'INVALID_GRAPH', JSON.stringify(held)); assert.match(held.message, /the phase “Checks”.*Take it out/);
});
test('who proposes: the connection and what the client said of itself; neither known is said so, and no Thai goes to an English page', async () => {
  assert.equal(clientName('', ''), UNKNOWN_CLIENT); assert.equal(clientName('ไม่บอกชื่อ', null), UNKNOWN_CLIENT); assert.equal(clientName('', '', 'Codex'), 'Codex'); assert.equal(clientName('Codex', '0.170.0', 'Codex'), 'Codex 0.170.0'); assert.equal(clientName('codex-mcp', '1', 'My laptop'), 'My laptop (codex-mcp 1)'); assert.equal(seenAs('ไม่บอกชื่อ'), UNKNOWN_CLIENT); assert.equal(seenAs(null), null);
  const { key, id } = ok(await me.post('/api/my/connections', { client: 'codex', engineering: true, projects: 'all' })), silent = bridge(app.url, key), p = await blank('Quiet client'); // it never says hello
  const rev = (await silent.call('project_read', { project: p })).revision, made = await silent.call('workflow_propose', { project: p, base_revision: rev, request_id: rid(), summary: 'x', workflow: graph(60) }); assert.equal(made.status, 'created', JSON.stringify(made));
  const via = (await world(p)).thread.at(-1).via; assert.equal(via, 'Codex'); assert.equal((app.context.db.prepare('SELECT client FROM mcp_calls WHERE key_id = ? LIMIT 1').get(id) as any).client, 'Codex');
  await silent.raw('tools/call', { name: 'project_list', arguments: {}, _meta: { 'io.modelcontextprotocol/clientInfo': { name: 'codex-mcp-client', title: 'Codex', version: '0.170.0' } } }); const last = app.context.db.prepare('SELECT client, client_version AS v FROM mcp_calls WHERE key_id = ? ORDER BY id DESC LIMIT 1').get(id) as any; assert.deepEqual([last.client, last.v], ['Codex', '0.170.0']); silent.stop();
  app.context.db.prepare("UPDATE mcp_calls SET client = 'ไม่บอกชื่อ' WHERE key_id = ?").run(id); assert.doesNotMatch(String(ok(await me.get('/api/my/connections')).connections.find((c: any) => c.id === id).last.client), THAI);
});
