// Long work on the machine, from the press of an employee to the last gate: in parts and units, stopped and gone on, after a crash of the script and of the app, and what is done is never made twice.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { bornOf } from '../server/local/run.ts';
import { goOnJob, stopJob } from '../server/local/person.ts';
import { frames, join, localApp, NO_BOX, PROJECT, PARTS } from './fakes/local.ts';
import { makeAgain } from '../server/local/again.ts';
import { openRun } from '../server/workflow.ts';

const skip = NO_BOX;
test('a job goes through its scripts to the gate, and the files are kept with it', { skip }, async () => {
  const x = await localApp();
  try {
    const id = await x.send();
    await x.settle();
    assert.deepEqual([x.state(id), openRun(x.db, id)?.at_step], [{ state: 'waiting', error: null, told: null }, 'look']);
    assert.deepEqual(x.tasks(id).map((t) => [t.part, t.state, t.unit_done, t.pid]), [['one', 'done', 4, null], ['two', 'done', 4, null], ['three', 'done', 4, null]]);
    assert.equal(x.events(id).filter((e) => e.kind === 'unit').length, 12);
    assert.deepEqual(fs.readdirSync(path.join(x.app.temp, 'data', 'outputs', id)).sort(), ['one.txt', 'three.txt', 'two.txt']);
    const step = x.db.prepare("SELECT * FROM steps WHERE step = 'frames'").get() as any;
    assert.deepEqual([step.ok, step.tokens_in, step.llm_mode], [1, 0, null]);
  } finally { await x.stop(); }
});

test('partAgain: one part is made again, the others keep every byte, before and after are written down, and the step that joins them runs again', { skip }, async () => {
  const x = await localApp({ steps: [{ id: 'frames', name: 'ทำภาพ', kind: 'local-script', script: 'frames' }, { id: 'join', name: 'ต่อ', kind: 'local-script', script: 'join' }, { id: 'approve', name: 'ดูทั้งคลิป', kind: 'gate' }] });
  try {
    const id = await x.send(), context = { ...x.app.context, project: x.project() }, out = path.join(x.app.temp, 'data', 'outputs', id), read = (n: string) => fs.readFileSync(path.join(out, n), 'utf8');
    await x.settle();
    const was = read('clip.txt');
    await makeAgain(context, { id: 1 }, id, 'two', 'มืดไป');
    await x.settle();
    assert.equal(x.state(id).state, 'waiting');
    const now = read('clip-2.txt'), [a, b] = [was.split('\n'), now.split('\n')];
    assert.deepEqual([a.slice(0, 4), a.slice(8)], [b.slice(0, 4), b.slice(8)], 'shots 1 and 3 of the new clip are those of the old one');
    assert.notDeepEqual(a.slice(4, 8), b.slice(4, 8));
    const kept = x.events(id).find((e) => e.kind === 'kept').more;
    assert.deepEqual([kept.part, kept.same, kept.files.map((f: any) => [f.part, f.before === f.after])], ['two', true, [['one', true], ['three', true]]]);
    assert.deepEqual(x.tasks(id).map((t) => [t.step, t.part, t.state]), [['frames', 'one', 'done'], ['frames', 'two', 'replaced'], ['frames', 'three', 'done'], ['join', 'all', 'replaced'], ['frames', 'two', 'done'], ['join', 'all', 'done']]);
    // somebody reaches into the folder of the job while the part is made again: it is seen
    fs.appendFileSync(path.join(x.app.temp, 'data', 'work', id, 'files', 'frames', 'one', '1.txt'), 'x');
    await assert.rejects(makeAgain(context, { id: 1 }, id, 'two', ''), /ไม่ตรงกับตอนที่ทำเสร็จ/);
    await assert.rejects(makeAgain(context, { id: 1 }, id, 'none', ''), /ไม่พบส่วนนี้/);
  } finally { await x.stop(); }
});

test('stop and go on: the process is gone, nothing that was done is made again', { skip }, async () => {
  // 16 units in the first part: two are done at the stop, and on a busy machine too it is still at work a good while later
  const x = await localApp({ scripts: [frames({ parts: [{ ...PARTS[0], units: 16 }, PARTS[1], PARTS[2]] }, ['--ms', '150']), join()] });
  try {
    const id = await x.send(), folder = path.join(x.app.temp, 'data', 'work', id, 'files', 'frames', 'one'); let pid = 0;
    await x.until(() => { const t = x.tasks(id)[0]; pid = t?.pid ?? 0; return t?.unit_done >= 2 && pid > 0; });
    stopJob(x.app.context, null, id);
    await x.settle();
    assert.deepEqual([x.state(id).state, /คุณหยุดไว้/.test(x.state(id).told!)], ['held', true]);
    assert.throws(() => process.kill(pid, 0), /ESRCH/);
    assert.deepEqual(x.tasks(id).map((t) => [t.state, t.stops]), [['stopped', 1], ['stopped', 1], ['stopped', 1]]);
    const done = x.tasks(id)[0].unit_done, files = Array.from({ length: done }, (_, i) => fs.readFileSync(path.join(folder, `${i + 1}.txt`), 'utf8'));
    goOnJob(x.app.context, null, id);
    await x.settle();
    assert.equal(x.state(id).state, 'waiting');
    assert.deepEqual(files, files.map((_, i) => fs.readFileSync(path.join(folder, `${i + 1}.txt`), 'utf8')), 'the units done before the stop are the same files');
    assert.equal(x.events(id).filter((e) => e.kind === 'unit').length, 24, 'no unit twice');
  } finally { await x.stop(); }
});

test('a script that breaks goes on by itself; twice at the same unit, and the job is set aside', { skip }, async () => {
  const x = await localApp({ scripts: [frames({}, ['--break', '3', '--once', 'x']), join()] });
  try {
    const id = await x.send();
    await x.settle();
    assert.equal(x.state(id).state, 'waiting');
    assert.deepEqual(x.tasks(id).map((t) => t.restarts), [1, 1, 1]);
  } finally { await x.stop(); }
  const y = await localApp({ scripts: [frames({}, ['--break', '3']), join()] });
  try {
    const id = await y.send();
    await y.settle();
    assert.match(y.state(id).error!, /ช็อต 1 เฟรม 3: สคริปต์หยุดเอง \(รหัส 3\) สองครั้งที่เดิม/);
    assert.deepEqual(y.tasks(id).map((t) => [t.state, t.unit_done]), [['held', 2], ['held', 0], ['held', 0]]);
    assert.match(y.tasks(id)[0].log_tail, /graphics card went away/);
  } finally { await y.stop(); }
});

test('a unit that takes too long is ended', { skip }, async () => {
  const x = await localApp({ scripts: [frames({ timeoutMin: 0.01, resumable: false }, ['--hang', '2']), join()] });
  try { const id = await x.send(); await x.settle(); assert.match(x.state(id).error!, /หมดเวลา/); } finally { await x.stop(); }
});

test('kill -9 of the app and of the script: at most the unit in hand is made again', { skip }, async () => {
  const x = await localApp({ scripts: [frames({}, ['--ms', '150']), join()] });
  const id = await x.send();
  await x.until(() => x.tasks(id)[0]?.unit_done >= 1);
  process.kill(-x.tasks(id)[0].pid, 'SIGKILL'); // the script alone: it goes on by itself
  await x.until(() => x.tasks(id)[0]?.restarts === 1 && x.tasks(id)[0].pid && x.tasks(id)[0].unit_done >= 2);
  const { pid } = x.tasks(id)[0], done = x.tasks(id)[0].unit_done;
  // the app is gone: its rows stay as they are, and nobody ended the script
  const copy = path.join(x.app.temp, 'after');
  x.db.exec(`VACUUM INTO '${path.join(x.app.temp, 'cut.db')}'`);
  await new Promise((r) => x.app.server.close(r));
  await x.until(() => { try { process.kill(pid, 0); return false; } catch { return true; } }); // closed in good order, the app takes its script with it
  fs.cpSync(path.join(x.app.temp, 'data'), copy, { recursive: true });
  for (const f of ['dotline.db', 'dotline.db-wal', 'dotline.db-shm']) fs.rmSync(path.join(copy, f), { force: true });
  fs.copyFileSync(path.join(x.app.temp, 'cut.db'), path.join(copy, 'dotline.db'));
  x.db.close();
  // the script that went on alone, as after a real kill -9 of the app: the row knows its number and when it began
  const orphan = spawn('/bin/sleep', ['60'], { detached: true, stdio: 'ignore' }), gone = new Promise((r) => { orphan.once('exit', (_, signal) => r(signal)); });
  const cut = new DatabaseSync(path.join(copy, 'dotline.db'));
  cut.prepare("UPDATE job_tasks SET pid = ?, born = ? WHERE state = 'running'").run(orphan.pid!, bornOf(orphan.pid!));
  cut.close();
  const y = await localApp({ config: { dataDir: copy, projectsDir: x.at, localDir: path.join(x.app.temp, 'local') }, allow: false });
  try {
    assert.equal(await gone, 'SIGKILL');
    await y.settle();
    assert.equal(y.state(id).state, 'waiting');
    assert.ok(y.events(id).filter((e) => e.kind === 'unit').length >= 12);
    assert.equal(new Set(y.events(id).filter((e) => e.kind === 'unit').map((e) => `${e.task_id} ${e.unit}`)).size, 12);
    assert.ok(y.events(id).some((e) => e.kind === 'restart' && e.unit > done - 1 && /แอปปิด/.test(e.more.why)));
  } finally { await y.stop(); }
});

test('the machine says no: off, not allowed, changed after it was allowed, no room, a paused project', { skip }, async () => {
  const off = await localApp({ config: { localScripts: false } });
  try { const id = off.put(); await off.settle(); assert.match(off.state(id).error!, /เครื่องนี้ยังไม่เปิดให้รันสคริปต์/); assert.equal(off.state(id).told, 'เครื่องทำงานนี้ต่อเองไม่ได้ แอปแจ้งทีมที่ดูแลแล้ว', 'nothing was made, so nothing is said to be kept'); } finally { await off.stop(); }
  const full = await localApp({ config: { leastFree: Number.MAX_SAFE_INTEGER } });
  try { const id = await full.send(); await full.settle(); assert.match(full.state(id).error!, /เหลือน้อยกว่า 5 GB/); } finally { await full.stop(); }
  const x = await localApp({ allow: false, scripts: [frames({}, ['--ms', '700']), join()] });
  try {
    const id = x.put();
    await x.settle();
    assert.match(x.state(id).error!, /ยังไม่อนุญาต/);
    await x.allowAll();
    const file = path.join(x.at, PROJECT, 'local', 'render.mjs');
    fs.appendFileSync(file, '\n');
    goOnJob(x.app.context, null, id); await x.settle();
    assert.match(x.state(id).error!, /สคริปต์เปลี่ยนหลังอนุญาต/);
    assert.equal(x.tasks(id).length, 0, 'nothing ran');
    await x.allowAll();
    goOnJob(x.app.context, null, id);
    await x.until(() => x.tasks(id)[0]?.unit_done >= 1).catch((e) => { throw new Error(JSON.stringify([x.state(id), x.tasks(id), x.events(id)]).slice(0, 3000), { cause: e }); });
    // paused: what runs stops within ten seconds, and goes on when the project is open again
    const at = Date.now();
    x.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(PROJECT);
    await x.until(() => x.tasks(id)[0].pid === null && x.tasks(id)[0].state === 'queued');
    assert.ok(Date.now() - at < 10_000);
    x.db.prepare("UPDATE projects SET status = 'active' WHERE id = ?").run(PROJECT);
    x.queue.kick();
    await x.until(() => x.tasks(id)[0].state === 'running'); // the part it was at, not the one after it
    assert.ok(x.tasks(id)[0].waited_ms < 5000 && x.tasks(id)[1].state === 'queued');
    x.db.prepare("UPDATE projects SET status = 'archived' WHERE id = ?").run(PROJECT); // enough: it goes on
    await x.until(() => x.tasks(id)[0].pid === null);
  } finally { await x.stop(); }
});

test('the line: a job that came first goes first, also when it comes back from a person; its parts go in their order', { skip }, async () => {
  const x = await localApp({ scripts: [frames({}, ['--ms', '120']), join()] });
  try {
    const one = await x.send('ขอคลิปแรก'), two = await x.send('ขอคลิปที่สอง');
    await x.until(() => x.state(one).state === 'waiting');
    const context = { ...x.app.context, project: x.project() };
    await makeAgain(context, { id: 1 }, one, 'one', 'มืดไป'); // while the second one is being made
    await x.settle();
    const order = x.events(one).concat(x.events(two)).filter((e) => e.kind === 'begun').sort((a, b) => a.id - b.id).map((e) => { const t = x.tasks(one).concat(x.tasks(two)).find((y) => y.id === e.task_id); return `${t.job_id === one ? 1 : 2}${t.part}`; });
    assert.deepEqual(order.slice(0, 3), ['1one', '1two', '1three']);
    // the waiting of a job is time on the clock, once: the first had the machine to itself at first, and no job can have waited longer than it was there
    const waited = (id: string) => x.tasks(id).reduce((n, t) => n + t.waited_ms, 0), there = (id: string) => Date.now() - Date.parse(x.tasks(id)[0].queued_at), worked = (id: string) => x.tasks(id).reduce((n, t) => n + t.worked_ms, 0);
    const first = x.tasks(one).filter((t) => t.asked === null).reduce((n, t) => n + t.waited_ms, 0); assert.ok(first < 700, `nobody was ahead of the first one, and it is said to have waited ${first} ms`);
    assert.ok(waited(two) > 500 && waited(two) + worked(two) <= there(two) + 50, `${waited(two)} + ${worked(two)} of ${there(two)} ms`);
    const back = order.lastIndexOf('1one'); assert.ok(back > 2 && back < order.length - 1 && order.slice(back + 1).every((o) => o.startsWith('2')), order.join(' '));
  } finally { await x.stop(); }
});
