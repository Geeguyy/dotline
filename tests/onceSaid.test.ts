// ONCE, proof on the run: the AI gets the rules of a step, says how each came out, and dotline keeps its own check beside those words. Both stay after the job ended; a word of the AI is never a pass.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { mcpClient, plainBrain } from './fakes/mcpClient.ts';
import { layFiles, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client; const open: ReturnType<typeof mcpClient>[] = [];
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => { app = await startTestApp({ latest: true }); me = await app.login('builder'); });
after(async () => { for (const c of open) c.close(); await app.stop(); });

test('the rules go out with the step; what the AI says of each stands beside what dotline checked, also after the person approved', async () => {
  const id = ok(await me.post('/api/projects', { name: 'Proved run', about: '', from: 'draft' })).id as string;
  await layFiles(me, id, { 'draft/form.json': { fields: [{ id: 'note', name: 'Note', kind: 'long', must: true }] }, 'draft/flow.json': { steps: [{ id: 'r', name: 'Report', who: 'ai', kind: 'ai', does: 'Write it.', where: 'client', outputs: [{ id: 'report', name: 'Report', kind: 'text' }, { id: 'line', name: 'Source line', kind: 'text' }] }, { id: 'g', name: 'Approve', who: 'person', kind: 'gate', does: 'Read it.' }] } });
  const s = ok(await me.post(`/api/studio/projects/${id}/sessions`)), ai = mcpClient(app.url, s.key, 'codex', '1'); open.push(ai); await ai.start(); const see = async () => ok(await me.get(`/api/studio/projects/${id}/sessions/${s.id}`)).work[0];
  const a = (await ai.call('apps_list')).apps[0], j = await ai.call('job_start', { app: a.app, schema_version: a.schema_version, inputs: { note: 'x' } }); assert.deepEqual((await see()).proof, [], 'nothing is handed in: nothing is proved');
  const t = await ai.call('step_next', { job: j.job }); assert.deepEqual(t.rules, ['Hands back “Report”', 'Hands back “Source line”']);
  const hand = (said: unknown) => ai.call('step_submit', { job: j.job, turn: t.turn, answer: { answer: 'Done.', outputs: { report: 'All of it.', line: '' } }, said });
  for (const bad of ['fine', [{ rule: 'x' }], [{ rule: 'x', holds: 'yes', words: 'y' }]]) { const r = await hand(bad).catch((e: Error) => e); assert.match(JSON.stringify(r instanceof Error ? r.message : r), /said/, 'told how to mend it'); }
  await hand([{ rule: t.rules[1], holds: true, words: 'The line is there' }]);
  const want = [['Report', 'Hands back “Report”', null, 'pass', 'dotline'], ['Report', 'Hands back “Source line”', 'The line is there', 'missing', 'nobody']], short = (w: any) => w.proof.map((p: any) => [p.step, p.rule, p.said, p.verdict, p.checked]);
  const w = await see(); assert.deepEqual(short(w), want);
  if (w.waits) { ok(await me.post(`/api/studio/projects/${id}/sessions/${s.id}`, { what: 'approve', job: j.job, hash: w.waits.hash })); const z = await see(); assert.equal(z.state, 'approved'); assert.deepEqual(short(z), want); }
});
