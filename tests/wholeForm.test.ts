// A choice is kept by its code (o1) and read by its words everywhere: by the AI, by the checks, by whoever reads the job. And a test case fills in the whole form, as an employee must:
// found by the tester of M1 at the dental clinic (S1), where the AI was given "o1" and the test had passed with the required choice left empty.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fill, inWords } from '../server/forms.ts';
import { layFiles, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, maker: Client, staff: Client;
const P = 'clinic-faq', ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const step = (id: string, name: string, who: string, more: object) => ({ id, name, who, does: '', agent: null, skills: [], tools: [], notes: [], ...more });
const FIELDS = [{ id: 'who', name: 'คนไข้', kind: 'text', must: true, max: 80 }, { id: 'care', name: 'การรักษา', kind: 'choice', must: true, options: [['o1', 'ถอนฟัน'], ['o2', 'อุดฟัน'], ['o3', 'ขูดหินปูน']], default: 'o1' }];
const FLOW = { steps: [
  step('s0', 'แยก', 'code', { kind: 'sort', sorts: [{ mark: 'ถอน', words: ['ถอนฟัน'] }] }),
  step('s1', 'คำแนะนำ', 'ai', { does: 'Give the care after the treatment.', notes: ['*'], onFail: { do: 'stop' } }),
  step('s2', 'กรอกครบ', 'code', { check: [{ rule: 'fields-present', fields: ['care'] }] }), step('s3', 'อ่าน', 'person', { to: { who: 'sender' } })] };
const one = (more: object) => ({ id: 'C-1', name: 'ถอนฟัน', given: 'คุณเอ', expect: 'กัดผ้าก๊อซ', off: null, ...more });
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); [maker, staff] = [(await app.login('clinic-builder')).in(P), (await app.login('clinic-staff')).in(P)]; await layFiles(maker, P, { 'brain/หลังรักษา.md': '- หลังถอนฟัน: กัดผ้าก๊อซ 1 ชั่วโมง งดบ้วนน้ำแรง\n', 'draft/flow.json': FLOW, 'draft/form.json': { fields: FIELDS }, 'draft/cases.json': { cases: [one({})] } }); });
after(async () => { await app.stop(); });
const lay = (cases: object[]) => layFiles(maker, P, { 'draft/cases.json': { cases } });

test('a case with a required field still open is not passed, and says which; the page knows it too; with the field it passes', async () => {
  const old = ok(await maker.post('/api/draft/test')); assert.deepEqual([old.right, old.total], [0, 1]); assert.match(old.results[0].why, /ใส่ไม่ครบตามฟอร์ม: การรักษา: ยังว่างอยู่/);
  await lay([one({ input: { who: 'คุณเอ', care: 'o1' } })]);
  const whole = ok(await maker.post('/api/draft/test')); assert.deepEqual([whole.right, whole.passed], [1, true], JSON.stringify(whole.results));
});

test('the AI, the marks and the checks are given the words of the choice, never its code; the job keeps the code and shows the words', async () => {
  ok(await maker.post('/api/draft/publish', {})); app.context.db.prepare("INSERT OR REPLACE INTO live_versions (project, workflow, version, set_by, set_at, trial) VALUES (?, 'main', 'v1', 'x', ?, 1)").run(P, new Date().toISOString());
  const { id } = ok(await staff.post('/api/jobs', { app: 'main', input: { who: 'คุณเอ', care: 'o1' } })); await settle(app);
  const rows = app.context.db.prepare('SELECT steps.kind, steps.input_text AS i, steps.output_text AS o, steps.detail AS d FROM steps JOIN runs ON runs.id = steps.run_id WHERE runs.job_id = ?').all(id) as any[], ai = rows.find((r) => r.kind === 'ai');
  assert.match(ai.i, /\[การรักษา\]: ถอนฟัน/); assert.match(ai.o, /กัดผ้าก๊อซ/); assert.match(rows.find((r) => r.kind === 'sort').d, /ถอน/);
  assert.doesNotMatch(JSON.stringify(rows), /\bo1\b/); assert.equal((app.context.db.prepare('SELECT input_json AS j FROM jobs WHERE id = ?').get(id) as any).j, '{"who":"คุณเอ","care":"o1"}');
});

test('a required choice nobody made is asked for, by the page and by a direct request, whatever its maker had first', async () => {
  const no = await staff.post('/api/jobs', { app: 'main', input: { who: 'คุณเอ' } }); assert.equal(no.status, 400); assert.match(no.data.error, /การรักษา: ยังว่างอยู่/);
  assert.throws(() => fill({ schema: 1, fields: FIELDS as any }, { who: 'ก', care: 'ถอนฟัน' }), /ไม่มีตัวเลือกนี้/);
  assert.deepEqual(inWords({ schema: 1, fields: FIELDS as any }, { who: 'o1', care: 'o2', other: 'o2' }), { who: 'o1', care: 'อุดฟัน', other: 'o2' }, 'only the choice is read by its words');
});
