// The sample "ตัดเสียงบทเรียน" from a person's own AI (story N4, on a made-up lesson whose right answer is known): the AI proposes, a person answers every row, this machine cuts, code proves it, a person listens, and the file says who.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { checkRule, spansIn } from '../server/steps/rules.ts';
import { startTestApp, useLive } from './helpers.ts';
import { mcpClient } from './fakes/mcpClient.ts';
import { approve } from '../server/local/approve.ts';
import { uploadPath } from '../server/uploads.ts';
import { NO_BOX } from './fakes/local.ts';
// @ts-ignore a plain script
import { makeLesson } from '../scripts/make-lesson.mjs';

const FFMPEG = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg'].find((f) => fs.existsSync(f)), skip = NO_BOX || (FFMPEG ? false : 'no ffmpeg on this machine: nothing can be cut'), ID = 'lesson-cut';
let app: Awaited<ReturnType<typeof startTestApp>>, kong: any, ai: ReturnType<typeof mcpClient>, lesson: any;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; }, here = (url: string) => url.replace(/:\d+\//, `:${new URL(app.url).port}/`);
const until = async (job: string, state: string) => { for (let i = 0; i < 400; i++) { const s = await ai.call('job_status', { job }); if (s.state === state) return s; assert.notEqual(s.state, 'stopped', JSON.stringify(s)); await new Promise((r) => { setTimeout(r, 50); }); } throw new Error(`never ${state}`); };
before(async () => {
  if (skip) return;
  app = await startTestApp({ latest: true, localScripts: true, leastFree: 0, runners: { python3: '/usr/bin/python3', ffmpeg: FFMPEG! } }); useLive(app, 'v1', ID);
  await approve(app.context, app.context.db.prepare("SELECT id FROM users WHERE role = 'owner'").get() as { id: number }, ID, 'cut');
  const admin = await app.login('admin'); kong = (await app.login('marketing')).in(ID); ok(await admin.post(`/api/admin/access/${ID}`, { dept: 'mkt', doors: 'both' }));
  ai = mcpClient(app.url, ok(await kong.post('/api/my/mcp-keys', {})).key); await ai.start(); lesson = makeLesson(path.join(app.temp, 'lesson'), { tone: true });
});
after(async () => { ai?.close(); await app?.stop(); });
const line = (c: any) => `${c.from.toFixed(2)}–${c.to.toFixed(2)} · ${c.kind} · ลองเสนอ`;
/** sends the lesson and lets the scripted AI propose; gives the job at its list */
async function begin(rows: string[]) {
  const slot = await ai.call('file_slot', { app: ID, field: 'lesson', name: 'lesson.wav' }), file = await (await fetch(here(slot.url), { method: 'PUT', body: new Uint8Array(fs.readFileSync(lesson.sound)) })).json() as any;
  const at = await ai.call('job_start', { app: ID, schema_version: 1, inputs: { lesson: file.file_id, words: lesson.words, keep: lesson.keep } }); assert.equal(at.state, 'step_due', JSON.stringify(at));
  const { now, seen } = await ai.steps(at.job, () => ({ answer: rows.join('\n') })); return { job: at.job as string, file: file.file_id as string, now, seen };
}
const list = async (job: string) => ok(await kong.get(`/api/jobs/${job}/machine`)).list;
const pcm = (wav: Buffer) => { let at = 12; while (wav.toString('latin1', at, at + 4) !== 'data') at += 8 + wav.readUInt32LE(at + 4); return wav.subarray(at + 8, at + 8 + wav.readUInt32LE(at + 4)); };

test('lines with two times: read in the ways people write them, and held against the times that are there and those nobody may touch', () => {
  assert.deepEqual(spansIn('1. 12.40–15.20 พูดซ้ำ\n- 1:02.5 - 1:04 ไอ\n๓.๕๐-๔').spans.map((s) => [s.from, s.to]), [[12.4, 15.2], [62.5, 64], [3.5, 4]]); assert.deepEqual(spansIn('ตัดบรรทัดแรก\n5-3').bad, [1, 2]);
  const rule = { rule: 'timed-rows', within: 'w', apart: 'k' } as const, say = (answer: string) => checkRule(rule, { answer, input: { w: '0–4 ก\n5–9 ข\n16–20 ค', k: '10–16 ฝึก' }, message: '', notes: {}, named: [], names: { k: 'ห้ามตัด' } });
  assert.equal(say('5–9').ok, true); assert.equal(say('9–10\n16–17').ok, true, 'side by side is not over'); assert.equal(say('').ok, true);
  for (const [answer, why] of [['9–10.5', /แถวที่ 1 ทับช่วงใน "ห้ามตัด"/], ['19–21', /เลยเวลา/], ['5–7\n6–8', /แถวที่ 2 ทับกับแถวอื่น/], ['ตัดออก', /ไม่ได้ขึ้นต้น/]] as const) { const r = say(answer); assert.equal(r.ok, false); assert.match(r.detail, why); }
});

test('the whole story: every row asked, the unsure one refused by the person, the protected wait whole to the sample, the input untouched, the file named after who listened', { skip }, async () => {
  const all = [...lesson.cuts, ...lesson.asked].sort((a: any, b: any) => a.from - b.from), { job, file, now, seen } = await begin(all.map(line));
  assert.match(seen[0].content, /เวลาให้ฝึก/); assert.match(seen[0].instructions, /Answer in the language of the person/); assert.equal(now.state, 'waits_for_a_person');
  const { rows } = await list(job); assert.equal(rows.length, 4); assert.equal(app.context.db.prepare('SELECT COUNT(*) AS n FROM job_tasks WHERE job_id = ?').get(job)!.n, 0, 'nothing is cut before every row is answered');
  assert.equal((await kong.post(`/api/jobs/${job}/list`, { rows: rows.slice(1).map(() => ({ answer: 'yes' })) })).status, 409);
  ok(await kong.post(`/api/jobs/${job}/list`, { rows: rows.map(([r]: string[]) => ({ answer: /ไม่แน่ใจ/.test(r) ? 'no' : 'yes' })) }));
  await until(job, 'waits_for_a_person'); const refused = await ai.call('job_files', { job }); assert.equal(refused.refused, 'not_decided');
  const shown = ok(await kong.get(`/api/jobs/${job}/machine`)); assert.deepEqual([shown.mark, shown.machine.ai], ['ร่าง ยังไม่มีคนผ่าน', true], 'an AI had a hand in it, and the page says so'); assert.match(ok(await kong.get(`/api/jobs/${job}`)).does, /^ฟังตั้งแต่ต้นจนจบ/, 'what the machine made is asked about, though the same person has read the list');
  // they hear that a row was wrong: back to the rows with the answers as they were, and the file is made anew
  assert.deepEqual([shown.signs, shown.canGoBack], [true, true]); ok(await kong.post(`/api/jobs/${job}/rows`, {})); const back = await list(job); assert.deepEqual([back.rows, back.prior.map((x: any) => x.answer)], [rows, rows.map(([r]: string[]) => (/ไม่แน่ใจ/.test(r) ? 'no' : 'yes'))]); assert.equal((await kong.post(`/api/jobs/${job}/rows`, {})).status, 409, 'they are there already'); assert.equal((await (await app.login('staff')).in(ID).post(`/api/jobs/${job}/rows`, {})).status, 404);
  ok(await kong.post(`/api/jobs/${job}/list`, { rows: back.prior })); await until(job, 'waits_for_a_person'); assert.equal(ok(await kong.get(`/api/jobs/${job}/machine`)).machine.looksAt.files.length, 1, 'the one made last, alone');
  ok(await kong.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: ok(await kong.get(`/api/jobs/${job}/draft`)).draftHash, heard: true }));
  const out = await ai.call('job_files', { job }); assert.deepEqual([out.mark, out.files.map((f: any) => f.name)], ['ฟังแล้วโดย Kongphop Saengthong', ['lesson-cut-2.wav']], 'the first one stays with the job under its own name');
  const got = await fetch(here(out.files[0].url)); assert.match(decodeURIComponent(got.headers.get('content-disposition')!), /ฟังแล้วโดย Kongphop Saengthong - lesson-cut-2\.wav/);
  const cut = pcm(Buffer.from(await got.arrayBuffer())), whole = pcm(fs.readFileSync(lesson.sound)), at = (s: number) => Math.round(s * lesson.rate) * 2, [keep] = spansIn(lesson.keep).spans, [asked] = lesson.asked;
  // from the refused row to the end of the wait of the learner: one piece, sample by sample, at one place of the result
  for (const s of [keep, asked]) { const piece = whole.subarray(at(s.from), at(s.to)), where = cut.indexOf(whole.subarray(at(asked.from) + 2000, at(asked.from) + 6000)) - 2000 + at(s.from) - at(asked.from); assert.ok(piece.equals(cut.subarray(where, where + piece.length)), `${s.from}–${s.to} is whole`); }
  const gone = (whole.length - cut.length) / 2 / lesson.rate, most = lesson.cuts.reduce((n: number, c: any) => n + c.to - c.from, 0); assert.ok(gone <= most + 0.02 && gone > most - 0.6, `${gone} of ${most} seconds are gone`);
  assert.equal(crypto.createHash('sha256').update(fs.readFileSync(uploadPath(app.context.config, file))).digest('hex'), crypto.createHash('sha256').update(fs.readFileSync(lesson.sound)).digest('hex'));
});

test('a proposal over the wait of the learner goes to the person instead of the list; what the person writes over it is named by its row, every other answer stays, and what was not played to its end is not called heard', { skip }, async () => {
  const [keep] = spansIn(lesson.keep).spans, bad = `${(keep.from + 1).toFixed(2)}–${(keep.to - 1).toFixed(2)} · เว้นนาน · เงียบ`, { job } = await begin([bad]), d = ok(await kong.get(`/api/jobs/${job}/draft`));
  assert.equal(await list(job), null, 'not yet a list'); assert.match(JSON.stringify(d.handed), /ทับช่วงใน/);
  ok(await kong.post(`/api/jobs/${job}/decision`, { decision: 'edit', text: line(lesson.cuts[0]), confirm: true, draftHash: d.draftHash }));
  for (let i = 0; i < 100 && !(await list(job)); i++) await new Promise((r) => { setTimeout(r, 20); });
  const no = await kong.post(`/api/jobs/${job}/list`, { rows: [{ answer: 'edit', text: bad }] }); assert.deepEqual([no.status, no.data.rows], [400, [1]]); assert.match(no.data.error, /แถวที่ 1 ทับช่วงใน "ช่วงที่ห้ามตัด"/);
  assert.equal(ok(await kong.get(`/api/jobs/${job}`)).state, 'waiting'); assert.equal(app.context.db.prepare('SELECT COUNT(*) AS n FROM job_tasks WHERE job_id = ?').get(job)!.n, 0, 'nothing is cut');
  ok(await kong.post(`/api/jobs/${job}/list`, { rows: [{ answer: 'yes' }] })); await until(job, 'waits_for_a_person');
  ok(await kong.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: ok(await kong.get(`/api/jobs/${job}/draft`)).draftHash })); const out = await ai.call('job_result', { job }); assert.deepEqual([out.mark, out.result === null || out.result.length > 0], ['ยังไม่ได้ฟังครบ ผ่านโดย Kongphop Saengthong', true]);
});
