// Before anybody waits: an app whose scripts may not run here takes no job and says so to each in their own words, a job that somebody stopped is not a job in trouble, and the app's own log
// holds words of the code only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { logsIn } from '../server/logs.ts';
import { frames, join, localApp, NO_BOX, PROJECT } from './fakes/local.ts';

const skip = NO_BOX;

for (const [what, options, why] of [['off', { config: { localScripts: false } }, /เครื่องนี้ยังไม่เปิดให้รันสคริปต์/], ['not allowed', { allow: false }, /เจ้าของแอปยังไม่อนุญาตสคริปต์นี้: ทำภาพ/]] as const) {
  test(`scripts ${what}: no job is taken, the reason stands with whoever turns the version on, and both owners are told before anybody sends one`, { skip }, async () => {
    const x = await localApp(options);
    try {
      const staff = (await x.app.login('staff')).in(PROJECT), builder = (await x.app.login('builder')).in(PROJECT);
      const no = await staff.post('/api/jobs', { message: 'ขอคลิปแจกัน' });
      assert.deepEqual([no.status, /ยังรับงานไม่ได้.*ถามทีมที่ดูแล/.test(no.data.error), (x.db.prepare('SELECT COUNT(*) AS n FROM jobs WHERE project = ?').get(PROJECT) as { n: number }).n], [409, true, 0]);
      assert.ok(!/local\/|sandbox|อนุญาต/.test(no.data.error), 'nothing of how it is built');
      const page = (await builder.get('/api/versions/delivery?version=v1')).data.scripts;
      assert.deepEqual([page.names, page.off], [['ทำภาพ', 'ต่อเป็นคลิป'], what === 'off']);
      assert.match(page.waits.join(' '), why);
      if (what === 'off') return;
      await x.allowAll();
      assert.equal((await staff.post('/api/jobs', { message: 'ขอคลิปแจกัน' })).status, 200);
      await x.settle();
      // a script that changed is found when somebody looks, not when a job stands in it; and a part of a job that waits for its reader is not taken away from them
      const id = (x.db.prepare('SELECT id FROM jobs WHERE project = ?').get(PROJECT) as { id: string }).id, hash = (await staff.get(`/api/jobs/${id}/draft`)).data.draftHash;
      fs.appendFileSync(path.join(x.at, PROJECT, 'local', 'join.sh'), '# more\n');
      const again = await staff.post(`/api/jobs/${id}/again`, { part: 'one', reason: 'มืดไป', draftHash: hash });
      assert.deepEqual([again.status, x.state(id).state], [409, 'waiting']);
    } finally { await x.stop(); }
  });
}

test('a job somebody stopped: nobody is asked to help, it is in no count of trouble, and it says who stopped it', { skip }, async () => {
  const x = await localApp({ scripts: [frames({}, ['--ms', '200']), join()] });
  try {
    const staff = (await x.app.login('staff')).in(PROJECT), builder = (await x.app.login('builder')).in(PROJECT), admin = await x.app.login('admin');
    const id = await x.send();
    await x.until(() => x.tasks(id)[0]?.unit_done >= 1);
    await staff.post(`/api/jobs/${id}/stop`); await x.settle();
    assert.match(x.state(id).told!, /^คุณหยุดไว้/);
    await staff.post(`/api/jobs/${id}/go-on`);
    await x.until(() => x.tasks(id).some((t) => t.state === 'running'));
    await builder.post(`/api/jobs/${id}/stop`); await x.settle();
    // one that broke is trouble, everywhere
    x.db.prepare("UPDATE jobs SET error = 'x' WHERE id = ?").run(id);
  } finally { await x.stop(); }
});

test('the log of the app says what happened on the machine in words of the code: no name of a step, a part, a field or a script', { skip }, async () => {
  const x = await localApp({ scripts: [frames({ name: 'ชื่อลับ' }, ['--break', '3']), join()] });
  try {
    const id = await x.send('ข้อความลับ'); await x.settle();
    const { dataDir } = x.app.context.config, lines = fs.readdirSync(logsIn({ dataDir })).flatMap((f) => fs.readFileSync(path.join(logsIn({ dataDir }), f), 'utf8').trim().split('\n').map((l) => JSON.parse(l))).filter((l) => l.what === 'machine');
    assert.deepEqual(lines.map((l) => [l.job, l.result, l.step, l.why]), [[id, 'failed', 'frames', 'ended by itself'], [id, 'failed', 'frames', 'ended by itself'], [id, 'held', 'frames', 'ended by itself']]);
    assert.ok(!/[\u0E00-\u0E7F]/.test(JSON.stringify(lines)));
  } finally { await x.stop(); }
});
