// The short words the app itself puts into an answer are in English for whoever reads English, and as they were for a workflow or a case saved with the Thai ones.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { layFiles, startTestApp } from './helpers.ts';
import { bridge, ownerClient } from './p1aHelp.ts';
import { sentWords } from '../studio/live/english.js';

const ok = (r: any) => { assert.ok(r.status < 300, `${r.status} ${r.body}`); return r.data; };
let app: Awaited<ReturnType<typeof startTestApp>>, me: any, ai: any, n = 0;
before(async () => { app = await startTestApp({ latest: true }); me = await ownerClient(app); ok(await me.post('/api/me/lang', { lang: 'en' })); ai = bridge(app.url, ok(await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' })).key); });
after(async () => { ai.stop(); await app.stop(); });
const rid = () => `own-words-${n += 1}`;
const FIND = { id: 'find', name: 'Find', who: 'code', kind: 'tool', tool: 'extract', put: 'facts', with: { text: 'field:text' }, set: { finds: [{ name: 'Size', take: 'number' }] } };
const CMP = { id: 'cmp', name: 'Compare', who: 'code', kind: 'tool', tool: 'compare-numbers', put: 'facts', with: { left: 'text:5', right: 'text:10' }, set: { how: '<=' } };
const OUT = [{ id: 'size', name: 'Size', kind: 'text', from: 'fact:Size' }, { id: 'cmp', name: 'Price', kind: 'text', from: 'fact:ผลเทียบ' }];
async function run(must: string[], more: object[] = []) {
  const project = ok(await me.post('/api/projects', { name: 'Words', about: '', from: 'draft' })).id as string;
  await layFiles(me, project, { 'draft/flow.json': { steps: [FIND, CMP, ...more], outputs: OUT }, 'draft/form.json': { fields: [{ id: 'text', name: 'Text', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'One', input: { text: 'no size here' }, must }] } });
  const s = await ai.call('test_start', { project, request_id: rid(), max_calls: 0 }); assert.ok(s.run, JSON.stringify(s)); let r: any; for (let i = 0; i < 200; i += 1) { r = await ai.call('test_result', { project, run: s.run }); if (r.status !== 'running') break; await new Promise((x) => { setTimeout(x, 50); }); }
  const one = await ai.call('test_result', { project, run: s.run, case: r.cases[0].id }); return { ...r.cases[0], one };
}
const RULE = (words: string[]) => ({ id: 'rule', name: 'Has the word', who: 'code', kind: 'check', from: 'fact:Size', check: [{ rule: 'contains', words }], onFail: { do: 'stop' } });

test('what Extract did not find and how Compare ended are English words, and a rule and a case can hold them', async () => {
  const r = await run(['output:Size:not found', 'output:Price:as asked'], [RULE(['not found'])]); assert.equal(r.result, 'pass', JSON.stringify(r)); assert.equal(r.one.cases[0].output, 'Size:\nnot found\n\nPrice:\nas asked');
});
test('a rule or a case saved with the Thai words goes on as it did', async () => {
  assert.equal((await run([], [RULE(['ไม่พบ'])])).result, 'pass'); assert.equal((await run(['ไม่พบ'])).result, 'pass'); assert.equal((await run(['เป็นไปตามที่บอก'])).result, 'pass');
});
test('a person who reads Thai gets them in Thai', async () => { ok(await me.post('/api/me/lang', { lang: 'th' })); try { assert.equal((await run(['ตามที่บอก'])).result, 'pass'); } finally { ok(await me.post('/api/me/lang', { lang: 'en' })); } });
test('a step sent over MCP without a name gets an English one, in a first build and in a change', async () => {
  const check = { kind: 'check', from: 'field:Text', rules: [{ rule: 'contains', words: ['tea'] }], fails: 'stop' };
  const m = await ai.call('workflow_create', { name: 'Unnamed', goal: 'x', request_id: rid(), workflow: { summary: 'x', fields: [{ name: 'Text', kind: 'long', must: true }], steps: [check], cases: [{ name: 'One', given: ['tea'], must: ['tea'], want: 'pass' }], outputs: [{ id: 'o', name: 'Text', kind: 'text', from: 'field:Text' }] } }); assert.ok(m.project, JSON.stringify(m));
  const now = await ai.call('project_read', { project: m.project }); assert.match(JSON.stringify(now), /"name":"Step 1"/); assert.doesNotMatch(JSON.stringify(now), /ขั้นที่/);
  const more = await ai.call('workflow_propose', { project: m.project, base_revision: now.revision, request_id: rid(), summary: 'x', changes: [{ op: 'add-step', step: check }] }); assert.equal(more.status, 'waits_for_apply', JSON.stringify(more)); assert.match(JSON.stringify(more), /Step 2/); assert.doesNotMatch(JSON.stringify(more), /ขั้นที่/);
});
test('what went into a step is headed in English wherever the heading stands', () => { assert.equal(sentWords('ข้อความ:\nHello\n\nร่าง:\nA cup'), 'Message:\nHello\n\nDraft:\nA cup'); assert.equal(sentWords('Draft:\nA note\nร่าง:\nof a person'), 'Draft:\nA note\nร่าง:\nof a person'); });
