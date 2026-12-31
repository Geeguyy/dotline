// A test session (server/studio/sessions.ts): a small MCP client, the real mcp.ts on stdio, does a draft that was never released, waits for the person, and its key opens nothing else and dies with the session.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layFiles, startTestApp, type Client } from './helpers.ts';
import { mcpClient } from './fakes/mcpClient.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, p = '', other = '';
const open: ReturnType<typeof mcpClient>[] = [], keys: string[] = [];
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const at = (id: string, more = '') => `/api/studio/projects/${id}/sessions${more}`, begin = async (id: string) => { const s = ok(await me.post(at(id))); keys.push(s.key); return s; }, end = async (id: string, s: string) => ok(await me.post(at(id, `/${s}`), { what: 'end' }));
const client = async (key: string, name = 'claude-code') => { const c = mcpClient(app.url, key, name, '2.1'); open.push(c); await c.start(); return c; };
const FLOW = { steps: [{ id: 'write', name: 'Write', who: 'ai', kind: 'ai', does: 'Write a caption.' }, { id: 'sign', name: 'Sign', who: 'person', kind: 'gate', does: 'Read the caption.' }, { id: 'short', name: 'Short enough', who: 'code', kind: 'check', check: [{ rule: 'length', max: 40 }], onFail: { do: 'stop' } }, { id: 'last', name: 'Finish', who: 'ai', kind: 'ai', does: 'Make it short.' }, { id: 'end', name: 'Read it', who: 'person', kind: 'gate', does: 'Is it right?' }] };
const fresh = async (name: string, canvas = true) => {
  const id = ok(await me.post('/api/projects', { name, about: '', from: 'draft' })).id as string; await layFiles(me, id, { 'draft/flow.json': FLOW, 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/cases.json': { cases: [{ id: 'C-1', name: 'Cup', input: { note: 'A blue cup' }, expect: 'cup' }] } });
  if (canvas) fs.writeFileSync(path.join(app.context.projects().find((x) => x.id === id)!.dir, 'draft', 'canvas.json'), JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { write: { evidence: [{ id: '1', name: 'Source line', type: 'output', required: true }] } } })); return id;
};
before(async () => { app = await startTestApp({ latest: true }); me = await app.login('builder'); p = await fresh('Session'); other = await fresh('Other', false); });
after(async () => { for (const c of open) c.close(); await app.stop(); });
const under = (dir: string): string[] => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? under(path.join(dir, e.name)) : e.isFile() ? [path.join(dir, e.name)] : []));

test('a whole session: one draft is seen, its steps are done, evidence is typed, the person decides on the page, and Runs keeps it by its client', async () => {
  const s = await begin(p); assert.match(s.key, /^wsb_/); assert.match(s.script, /mcp\.ts$/); assert.ok(s.url.startsWith('http://127.0.0.1:'));
  const ai = await client(s.key), { apps } = await ai.call('apps_list'); assert.deepEqual(apps.map((a: any) => [a.app, a.release, a.on_trial]), [[p, s.id, true]]);
  const j = await ai.call('job_start', { app: p, schema_version: apps[0].schema_version, inputs: { note: 'A blue cup' } }); assert.deepEqual([j.state, j.step, j.of_steps], ['step_due', 1, 5], JSON.stringify(j)); assert.match(j.page, new RegExp(`/testing/external/${s.id}$`));
  const step = await ai.call('step_next', { job: j.job }); assert.deepEqual(Object.keys(step.answer_schema.properties.outputs.properties), ['e1']); assert.match(JSON.stringify(step.answer_schema), /Source line/);
  const answer = (extra = {}) => ({ ...Object.fromEntries(Object.entries(step.answer_schema.properties).filter(([k]) => k !== 'outputs').map(([k, v]: any) => [k, v.type === 'boolean' ? true : v.type === 'array' ? [] : 'A blue cup.'])), ...extra });
  assert.equal((await ai.call('step_submit', { job: j.job, turn: step.turn, answer: answer() })).refused, 'bad_answer', 'evidence that lacks is asked for again');
  const w = await ai.call('step_submit', { job: j.job, turn: step.turn, answer: answer({ outputs: { e1: 'The note, line 1' } }) }); assert.equal(w.state, 'waits_for_a_person', JSON.stringify(w));
  // the client cannot say yes: no tool does it, the result is not given, and its key opens no address of the page
  assert.equal((await ai.call('job_approve', { job: j.job })).refused, 'unknown_tool'); assert.equal((await ai.call('job_result', { job: j.job })).refused, 'not_decided'); assert.equal((await ai.call('step_submit', { job: j.job, turn: step.turn, answer: answer() })).refused, 'already_submitted');
  const raw = await fetch(`${app.url}${at(p, `/${s.id}`)}`, { method: 'POST', headers: { authorization: `Bearer ${s.key}`, 'content-type': 'application/json' }, body: JSON.stringify({ what: 'approve', job: j.job }) }); assert.equal(raw.status, 401);
  const v = ok(await me.get(at(p, `/${s.id}`))), one = v.work[0]; assert.deepEqual([one.state, one.due, one.dueFrom, one.waits.draft], ['waiting', 'sign', 'person', 'A blue cup.']); assert.deepEqual(one.waits.facts.map((f: any) => f.value), ['The note, line 1']); assert.equal(one.steps[0].client, 'claude-code 2.1');
  assert.equal((await me.post(at(p, `/${s.id}`), { what: 'back', job: j.job, hash: one.waits.hash, words: '' })).status, 400); ok(await me.post(at(p, `/${s.id}`), { what: 'approve', job: j.job, hash: one.waits.hash }));
  const { now, seen } = await ai.steps(j.job, (x) => Object.fromEntries(Object.entries(x.answer_schema.properties).map(([k, y]: any) => [k, y.type === 'boolean' ? true : y.type === 'array' ? [] : 'Blue cup.']))); assert.deepEqual([now.state, seen.length], ['waits_for_a_person', 1], JSON.stringify(now));
  const x = ok(await me.get(at(p, `/${s.id}`))).work[0]; ok(await me.post(at(p, `/${s.id}`), { what: 'approve', job: j.job, hash: x.waits.hash })); assert.equal((await ai.call('job_result', { job: j.job })).result, 'Blue cup.');
  const row = ok(await me.get('/api/studio/world')).projects.find((y: any) => y.id === p); assert.deepEqual([row.sessions[0].clients, row.sessions[0].jobs, row.sessions[0].approved, row.version], [['claude-code 2.1'], 1, 1, null], 'kept, and no release');
  assert.match(ok(await me.get(at(p, `/${s.id}`))).work[0].steps[0].output, /^A blue cup\.\n\n\[Source line\]: The note, line 1$/, 'the typed output stands beside the answer, also when the job is decided');
  await end(p, s.id); assert.ok((await ai.call('apps_list')).text ?? true); const dead = await fetch(`${app.url}/api/mcp/tools`, { headers: { authorization: `Bearer ${s.key}` } }); assert.equal(dead.status, 401);
  const kept = ok(await me.get(at(p, `/${s.id}`))); assert.deepEqual([kept.state, kept.work[0].state, kept.work[0].steps.filter((y: any) => y.by === 'client').length], ['ended', 'approved', 2]); assert.equal((await me.post(at(p, `/${s.id}`), { what: 'end' })).status, 409);
});
test('sent back: the client gets the reason and does it again', async () => {
  const s = await begin(other), ai = await client(s.key, 'codex'), j = await ai.call('job_start', { app: other, schema_version: 1, inputs: { note: 'A blue cup' } }), fill = (x: any) => Object.fromEntries(Object.entries(x.answer_schema.properties).map(([k, y]: any) => [k, y.type === 'boolean' ? true : y.type === 'array' ? [] : 'A blue cup.'])); await ai.steps(j.job, fill);
  const one = ok(await me.get(at(other, `/${s.id}`))).work[0]; ok(await me.post(at(other, `/${s.id}`), { what: 'back', job: j.job, hash: one.waits.hash, words: 'Too plain' })); const again = await ai.steps(j.job, fill); assert.match(again.seen[0].content, /Too plain/); await end(other, s.id);
});
test('the key opens its own draft only; another key does not open the draft; a session that ran out is dead; a second one is refused while one is open', async () => {
  const s = await begin(p), ai = await client(s.key); assert.equal((await me.post(at(p))).status, 409);
  assert.equal((await ai.call('job_start', { app: other, schema_version: 1, inputs: { note: 'x' } })).refused, 'no_scope'); assert.equal((await ai.call('job_start', { app: 'customer-reply', schema_version: 1, inputs: { message: 'x' } })).refused, 'no_scope'); assert.equal((await ai.call('brain_map')).refused, 'no_scope');
  const j = await ai.call('job_start', { app: p, schema_version: 1, inputs: { note: 'A blue cup' } }), t = await begin(other), ai2 = await client(t.key); assert.equal((await ai2.call('job_status', { job: j.job })).refused, 'not_found'); assert.equal((await ai2.call('job_start', { app: p, schema_version: 1, inputs: { note: 'x' } })).refused, 'no_scope');
  const mine = ok(await me.post('/api/my/mcp-keys', { label: 'Mine' })).key; keys.push(mine); const ai3 = await client(mine); assert.equal((await ai3.call('apps_list')).apps.some((a: any) => a.app === p), false); assert.equal((await ai3.call('job_status', { job: j.job })).refused, 'not_found'); assert.ok((await ai3.call('job_start', { app: p, schema_version: 1, inputs: { note: 'x' } })).refused);
  const past = '2020-01-01T00:00:00.000Z', { db } = app.context; db.prepare('UPDATE studio_sessions SET until = ? WHERE id = ?').run(past, s.id); db.prepare('UPDATE mcp_keys SET expires_at = ? WHERE id = (SELECT key_id FROM studio_sessions WHERE id = ?)').run(past, s.id);
  assert.equal((await fetch(`${app.url}/api/mcp/tools`, { headers: { authorization: `Bearer ${s.key}` } })).status, 401); assert.equal(ok(await me.get(at(p, `/${s.id}`))).state, 'expired'); await end(other, t.id);
});
test('a Condition is refused, only the owner opens one, and no key stands in a file, a row or an answer after the first', async () => {
  const f = path.join(app.context.projects().find((x) => x.id === other)!.dir, 'draft', 'canvas.json'), { NOT_RUN } = await import('../server/studio/canvas.ts'); fs.writeFileSync(f, JSON.stringify({ branches: [{ id: 'b1', name: 'Long?', does: '', after: 'write', paths: [{ label: 'Yes', to: 'sign' }, { label: 'No', to: 'last' }] }], groups: [], lines: [], loose: [], steps: {} }));
  assert.deepEqual([(await me.post(at(other))).data.error, ok(await me.get(at(other))).plan.why], [NOT_RUN, NOT_RUN]); fs.rmSync(f);
  assert.notEqual((await (await app.login('builder2')).post(at(p))).status, 200);
  const answers = JSON.stringify([ok(await me.get('/api/studio/world')), ok(await me.get(at(p))), ...(await Promise.all(ok(await me.get(at(p))).sessions.map(async (s: any) => ok(await me.get(at(p, `/${s.id}`))))))]); assert.ok(keys.length >= 5);
  app.context.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); const files = under(app.temp).map((x) => fs.readFileSync(x)); // a finding is told without the key itself
  for (const [i, k] of keys.entries()) { assert.equal(answers.includes(k), false, `key ${i} is in an answer`); assert.equal(files.some((x) => x.includes(k)), false, `key ${i} is in a file`); }
});
test('a step with a note and a form: what is missing in the form is no reason to say that the notes do not know it', async () => {
  const id = await fresh('With a note', false), { steps } = FLOW; ok(await me.call('POST', '/api/notes', { seen: null, name: 'Rules', text: 'Never guess.', why: '', approve: true }, { 'x-touchstone-project': id }));
  await layFiles(me, id, { 'draft/flow.json': { steps: [{ ...steps[0], notes: ['Rules'] }, ...steps.slice(1)] } }); const s = await begin(id), ai = await client(s.key), { apps } = await ai.call('apps_list');
  const j = await ai.call('job_start', { app: id, schema_version: apps[0].schema_version, inputs: { note: 'A cup, no price' } }), step = await ai.call('step_next', { job: j.job }); assert.match(step.content, /\[\[Rules\]\]/);
  assert.doesNotMatch(step.content, /Take facts only from <notes>/); assert.match(step.content, /what this piece of work is about from <input>/); assert.match(step.content, /missing in <input>[^.]*"known" stays true/); assert.match(step.answer_schema.properties.known.description, /missing in the input is no reason/);
  await end(id, s.id);
});
test('a step reads what every AI step before it gave, not only the last answer', async () => {
  const id = await fresh('Two captions', false), one = (n: string, name: string) => ({ id: n, name, who: 'ai', kind: 'ai', does: name }); await layFiles(me, id, { 'draft/flow.json': { steps: [one('a', 'Caption one'), one('b', 'Caption two'), one('c', 'Join both')] } });
  const s = await begin(id), ai = await client(s.key), { apps } = await ai.call('apps_list'); let j = await ai.call('job_start', { app: id, schema_version: apps[0].schema_version, inputs: { note: 'A blue cup' } }); const read: string[] = [];
  for (const words of ['Blue cup, first.', 'Second: a cup in blue.']) { const x = await ai.call('step_next', { job: j.job }); read.push(x.content); await ai.call('step_submit', { job: j.job, turn: x.turn, answer: { answer: words } }); }
  const last = (await ai.call('step_next', { job: j.job })).content as string; assert.match(read[1], /<work>\nBlue cup, first\.\n<\/work>/, 'one answer stands alone, as before');
  assert.match(last, /<work>\n\[Caption one\]:\nBlue cup, first\.\n\n\[Caption two\]:\nSecond: a cup in blue\.\n<\/work>/); assert.match(last, /the last one is the newest/); await end(id, s.id);
});
test('what a person wrote on a step of the canvas is in step_next and in the copy the session keeps', async () => {
  const id = await fresh('Typed on the canvas', false), { dir } = app.context.projects().find((x) => x.id === id)!; fs.writeFileSync(path.join(dir, 'draft', 'canvas.json'), JSON.stringify({ branches: [], groups: [], lines: [], loose: [], steps: { write: { constraints: 'End with the word DONE', instructions: 'Name the colour first.' } } }));
  const s = await begin(id), ai = await client(s.key), { apps } = await ai.call('apps_list'), j = await ai.call('job_start', { app: id, schema_version: apps[0].schema_version, inputs: { note: 'A blue cup' } }), step = await ai.call('step_next', { job: j.job });
  assert.match(step.content, /<orders>\nWrite a caption\.[^<]*Name the colour first\.[^<]*End with the word DONE\n<\/orders>/); const { forTrial, getVersion } = await import('../server/versions.ts'); assert.match(JSON.stringify(getVersion(forTrial(app.context.projects().find((x) => x.id === id)!, s.id).workflowDir, s.id).flow), /End with the word DONE/); await end(id, s.id);
});
test('what the workflow says it gives out is what the person approves and what the client gets, not the short answer beside it', async () => {
  const id = await fresh('Report', false); await layFiles(me, id, { 'draft/flow.json': { steps: [{ id: 'r', name: 'Report', who: 'ai', kind: 'ai', does: 'Write the report.', where: 'client', outputs: [{ id: 'report', name: 'Report', kind: 'text' }, { id: 'rows', name: 'Rows', kind: 'json' }] }, { id: 'g', name: 'Approve', who: 'person', kind: 'gate', does: 'Read it.' }], outputs: [{ id: 'o1', name: 'The report', kind: 'text', from: 'fact:report' }, { id: 'o2', name: 'The rows', kind: 'json', from: 'fact:rows' }] } });
  const s = await begin(id), ai = await client(s.key), { apps } = await ai.call('apps_list'), j = await ai.call('job_start', { app: id, schema_version: apps[0].schema_version, inputs: { note: 'A cup' } }), x = await ai.call('step_next', { job: j.job });
  await ai.call('step_submit', { job: j.job, turn: x.turn, answer: { answer: 'Done.', outputs: { report: 'The whole report.', rows: '[1]' } } });
  const w = ok(await me.get(at(id, `/${s.id}`))).work[0].waits, all = 'The report:\nThe whole report.\n\nThe rows:\n[1]'; assert.equal(w.draft, all); ok(await me.post(at(id, `/${s.id}`), { what: 'approve', job: j.job, hash: w.hash })); assert.equal((await ai.call('job_result', { job: j.job })).result, all); await end(id, s.id);
});
test('what is handed in for a step is held against each of its rules: what came passes by dotline, what did not is missing, and the word of the AI stands apart', async () => {
  const id = await fresh('Proved'), s = await begin(id), { provedAt, rulesAt } = await import('../server/capability/session.ts'), { forTrial } = await import('../server/versions.ts'), at1 = { ...app.context, project: forTrial(app.context.projects().find((x) => x.id === id)!, s.id) } as never;
  const rules = rulesAt(at1, s, 'write'); assert.deepEqual(rules.map((r) => r.rule), ['Hands back “Source line”']); const go = (answer: object, said: any[] = []) => provedAt(at1, s, 'write', answer as never, said).map((p) => [p.verdict, p.checked, p.said]);
  assert.deepEqual(go({ answer: 'A blue cup.', outputs: { e1: 'The note, line 1' } }), [['pass', 'dotline', null]]); assert.deepEqual(go({ answer: 'A blue cup.' }, [{ rule: rules[0].rule, holds: true, words: 'It is there' }]), [['missing', 'nobody', 'It is there']]);
  await end(id, s.id);
});
