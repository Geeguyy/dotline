// เดือนตัวอย่าง: the made-up month of a sample is a file of it (demo/month.json); a copy from before it had one is shown the month too, and nothing is written into it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp, useLive } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, builder: any, sent: string[] = [];
before(async () => {
  app = await startTestApp({ latest: true, trialLogin: true }); useLive(app, 'v2');
  const staff = await app.login('staff'); builder = await app.login('builder');
  for (const words of ['มีหน้าร้านไหมคะ', 'ของยังไม่ถึงเลย']) { const { data } = await staff.post('/api/jobs', { message: words, requestId: crypto.randomUUID() }); sent.push(data.id); for (let i = 0; i < 200; i += 1) { if (['waiting', 'asking', 'held'].includes((app.context.db.prepare('SELECT state FROM jobs WHERE id = ?').get(data.id) as any).state)) break; await new Promise((r) => setTimeout(r, 25)); } }
});
after(async () => { await app.stop(); });

test('a data folder from before, whose copy of the sample is older, shows the month too, and nothing is written into it', async () => {
  const home = app.context.config.projectsDir, noted = path.join(home, '.samples.json'), at = path.join(home, 'customer-reply/demo/month.json'), kept = fs.readFileSync(at), was = fs.readFileSync(noted, 'utf8');
  const note = (version: number) => fs.writeFileSync(noted, JSON.stringify({ ...JSON.parse(was), 'customer-reply': { version, at: '2026-12-01T00:00:00Z' } }));
  fs.rmSync(at); note(2); const ask = async () => (await builder.get('/api/project-files/customer-reply')).data.files;
  assert.equal((await ask())['demo/month.json'], undefined, 'a copy of the newest version from which it was taken out stays without');
  note(1);
  assert.equal((await ask())['demo/month.json'].value.jobs.length, 162); assert.ok(!fs.existsSync(at));
  fs.writeFileSync(at, kept); fs.writeFileSync(noted, was);
});
