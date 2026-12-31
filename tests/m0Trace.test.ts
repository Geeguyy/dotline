// Team T of M0: the difference between two versions node by node, one round as a time line, and the filters of the lists of jobs. Their rules, without drawing;
// then the two lists as the server counts them.
import assert from 'node:assert/strict';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.ts'; // first: the parts of the server are loaded in the order the app loads them
import { ROOT } from '../server/config.ts';
import { listVersions } from '../server/versions.ts';

let app: any, builder: any, staff: any, workflow: any;
before(async () => {
  app = await startTestApp({ latest: true });
  [builder, staff] = [await app.login('builder'), await app.login('staff')];
  builder.project = staff.project = 'customer-reply';
  workflow = (await builder.get('/api/workflows/draft')).data;
});
after(() => app.stop());

const version = (id: string, change: any = {}, notes: any = null) => { const v = workflow.versions.find((x: any) => x.id === id); return { ...v, config: { ...v.config, ...change }, notes: notes ?? v.notes }; };

// ---------- the difference ----------

test('a version is never older than the one it was made from', () => {
  const all = listVersions(path.join(ROOT, 'samples', 'customer-reply', 'workflows', 'draft'));
  for (const v of all) if (v.basedOn) assert.ok(all.find((x) => x.id === v.basedOn)!.createdAt < v.createdAt, v.id);
});
