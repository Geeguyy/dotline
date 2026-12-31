// P1-B, part C: a case kept as one text runs in a form of one field, as the page shows it. Code alone, no AI is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp, type Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';
import { bridge, graph } from './p1bHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client, ai: ReturnType<typeof bridge>;
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); const { data } = await me.post('/api/my/connections', { client: 'claude', engineering: true, projects: 'all' }); ai = bridge(app.url, data.key); await ai.hello(); });
after(async () => { ai?.stop(); await app.stop(); });
test('the text of the case is the field: nothing is said to be empty', async () => {
  const p = (await me.post('/api/projects', { name: 'One text', about: '', from: 'draft' })).data.id; const made = await ai.call('workflow_propose', { project: p, base_revision: (await ai.call('project_read', { project: p })).revision, request_id: 'request-0001', summary: 'First', goal: 'Captions', workflow: graph(60) }); assert.equal(made.status, 'created', JSON.stringify(made));
  const files = fs.readdirSync(app.context.config.projectsDir, { recursive: true }).map(String).filter((f) => f.includes(p) && f.endsWith('cases.json')); assert.equal(files.length, 1, files.join());
  const file = path.join(app.context.config.projectsDir, files[0]!), kept = JSON.parse(fs.readFileSync(file, 'utf8')); for (const c of kept.cases) { assert.ok(c.given); c.input = {}; } fs.writeFileSync(file, JSON.stringify(kept));
  me.project = p; const run = await me.post(`/api/studio/projects/${p}/tests`, {}); assert.equal(run.status, 200, JSON.stringify(run.data)); let r: any;
  for (let i = 0; i < 100; i += 1) { r = (await me.get(`/api/studio/projects/${p}/tests/${run.data.id}`)).data; if (!['waiting', 'running', 'queued'].includes(r.state ?? r.run?.state)) break; await new Promise((x) => { setTimeout(x, 50); }); }
  const said = JSON.stringify(r); assert.doesNotMatch(said, /is empty|ยังว่างอยู่|does not fill the form/, said.slice(0, 900)); assert.match(said, /"verdict":"pass"/, said.slice(0, 1500));
});
