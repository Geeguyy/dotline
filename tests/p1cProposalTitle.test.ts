// P1-B, part C: the title of a proposal is cut at a word and says so; the whole sentence stays with it. No AI is asked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp, type Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';
import { bridge, graph } from './p1bHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>;
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); const { data } = await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' }); ai = bridge(app.url, data.key); await ai.hello(); });
after(async () => { ai?.stop(); await app.stop(); });
test('a long summary: the title ends at a word with an ellipsis, the thread keeps all of it', async () => {
  const p = (await me.post('/api/projects', { name: 'Titles', about: '', from: 'draft' })).data.id, rev = async () => (await ai.call('project_read', { project: p })).revision;
  await ai.call('workflow_propose', { project: p, base_revision: await rev(), request_id: 'request-0001', summary: 'First', goal: 'Captions', workflow: graph(60) });
  const summary = 'Add the date of the check to the results, and say in the first step what a missing vendor name looks like';
  const made = await ai.call('workflow_propose', { project: p, base_revision: await rev(), request_id: 'request-0002', summary, changes: [{ op: 'add-step', step: { name: 'Day', kind: 'tool', tool: 'today' } }] }); assert.equal(made.status, 'waits_for_apply', JSON.stringify(made));
  const said = JSON.stringify((await me.get('/api/studio/world')).data.projects.find((x: any) => x.id === p));
  assert.ok(said.includes('Add the date of the check to the results, and say in the first step what a…"'), said.match(/Add the date[^"]*"/g)?.join('\n')); assert.ok(said.includes(summary));
});
