// The Architect with made tools (CONTRACT-TOOLS.md, part T2): it is told what the project really has, generated each time; a skill is its brief, read whole; a tool that is missing becomes a spec without
// code that a step names, so that the draft is whole with a named hole; a part nothing can do does not throw away the rest. No AI is asked: the answer to the skill is one written by hand in the form
// of the Architect (tests/fixtures/skills/lecture-tidy/architect-answer.json says so), and the skill itself is made up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { layOps } from '../server/architect/change.ts';
import { BUILT_TOOLS, readAnswer, shapeOf, SKILL_IS_DATA, factSources, noNotes, lacksOf, roomForData } from '../server/architect/draft.ts';
import { madeTool } from '../server/architect/madeHere.ts';
import { meansOf, meansPlain, meansWords, toolLine } from '../server/architect/means.ts';
import { companyOf } from '../server/access.ts';
import { addTool, markRegistered } from '../server/made/store.ts';
import { briefOf } from '../server/architect/skill.ts';
import { withCode } from '../server/appAgents/shelf.ts';
import { CAN } from '../server/appAgents/slots.ts';
import { fakeAi, layFiles, startTestApp, type Client } from './helpers.ts';

const DIR = path.join(import.meta.dirname, 'fixtures', 'skills', 'lecture-tidy');
const FILES = ['SKILL.md', 'references/review-steps.md'].map((name) => ({ name, text: fs.readFileSync(path.join(DIR, name), 'utf8') }));
const RECORDED = JSON.parse(fs.readFileSync(path.join(DIR, 'architect-answer.json'), 'utf8'));
let app: Awaited<ReturnType<typeof startTestApp>> & { maker?: Client }, mine: Client & { project?: string };
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in', runners: { ffmpeg: '/opt/made-up/ffmpeg', ffprobe: '/opt/made-up/ffprobe' }, madeTools: true } as never);
  const maker = await app.login('builder2'), pid = ok(await maker.post('/api/projects', { name: 'บทเรียน', about: 'x', from: 'draft', kind: 'app' })).id; app.maker = maker; mine = Object.assign(maker.in(pid), { project: pid });
});
after(async () => { await app.stop(); });
/** the account of the app, as if it could be asked; what comes back is the answer given here, never an AI's */
async function asked(answer: Record<string, unknown>, work: () => Promise<{ status: number; data: any }>) {
  const ai = fakeAi(app, () => answer), was = app.context.llm;
  app.context.llm = { ...app.context.llm, status: async () => ({ ok: true as const }) };
  try { return { got: await work(), sent: ai.sent }; } finally { app.context.llm = was; ai.restore(); }
}

test('a skill as the brief, read whole, becomes a draft with a file field, tool steps, wanted tools, an AI step and a person who watches: the recorded answer of the made-up skill', async () => {
  const { got, sent } = await asked(RECORDED, () => mine.post('/api/architect/draft', { brief: 'ทำ skill นี้ให้เป็นงานของครูทุกคน', skill: { files: FILES } }));
  const d = ok(got), q = sent[0];
  // what went in: the skill, each file whole and said to be so, as data; what the project has, generated
  for (const f of FILES) { assert.ok(q.prompt.includes(f.text.trim()), `${f.name} reached the Architect whole`); assert.ok(q.prompt.includes(`(${[...f.text].length.toLocaleString('en')} characters, whole)`)); }
  assert.ok(q.prompt.indexOf('=== SKILL.md') < q.prompt.indexOf('=== references/review-steps.md'), 'SKILL.md first');
  assert.ok(q.prompt.includes(SKILL_IS_DATA) && /<means>[\s\S]*video = [\s\S]*file:<id of a step before>[\s\S]*Tools that are missing may be built here[\s\S]*ffmpeg, ffprobe[\s\S]*<\/means>/.test(q.prompt));
  assert.deepEqual(d.skill.files.map((f: any) => [f.name, f.characters]), FILES.map((f) => [f.name, [...f.text].length]));
  // what came out
  assert.deepEqual([d.result, d.dropped], ['draft', []]);
  assert.deepEqual(d.fields.map((f: any) => [f.kind, f.accept ?? null, f.must]), [['file', 'video', true], ['long', null, false]]);
  assert.deepEqual(d.steps.map((s: any) => [s.kind, s.tool ?? null]), [['tool', 'wanted:find-quiet'], ['ai', null], ['tool', 'wanted:keep-spans'], ['tool', 'compare-numbers'], ['gate', null]]);
  assert.deepEqual(d.steps[0].with, { recording: 'field:f1', least_seconds: 'text:1.2' }, 'the file field is read by its id');
  assert.deepEqual(d.wanted.map((w: any) => [w.id, w.inputs.map((p: any) => p.kind), w.outputs.map((p: any) => p.kind), w.programs, w.refused]), [['find-quiet', ['video', 'number'], ['json', 'number'], ['ffmpeg', 'ffprobe'], []], ['keep-spans', ['video', 'json'], ['video', 'number', 'number', 'number'], ['ffmpeg', 'ffprobe'], []]]);
  assert.equal(d.steps[0].wanted.purpose, RECORDED.wanted[0].purpose, 'the step that waits for a tool carries the spec it was asked with');
  assert.equal(d.lacks.filter((l: string) => /ใช้เครื่องมือที่ยังไม่มี/.test(l)).length, 2, 'each hole is named');
  assert.deepEqual([d.cannot.length, d.left.length], [1, 1], 'what nothing here does is said, and the rest stands');
  assert.ok(!('code' in d.wanted[0]), 'the Architect writes no code: the Tool Builder does');
});

test('R-JKMJ7AD8 could answer "cannot" because nobody told it what there is: now every question carries the list, generated, and no order says that files or videos cannot be read', async () => {
  const { sent } = await asked({ result: 'cannot', questions: [], cannot: [{ what: 'อ่านวิดีโอ', why: 'แอปทำไม่ได้', instead: '' }], left: [], name: '', summary: '', steps: [], fields: [], cases: [], notes: [], requirements: { goal: '', constraints: [], inputs: [], outputs: [] }, wanted: [] }, () => mine.post('/api/architect/draft', { brief: 'ตัดช่วงเงียบออกจากคลิปสอน' }));
  const system = withCode('architect').parts.system;
  assert.ok(!/make a picture, a sound or a video|somebody's files|cannot do:/.test(system) && !/somebody's files|run at a time of day/.test(CAN), 'neither the orders nor the words of the slots say it');
  assert.match(sent[0].prompt, /<means>\nKinds of step: ai, check, ask, sort, gate, tool[\s\S]*A file field takes one file of one kind: image = [\s\S]*video = /);
  // the list is the project's own: a registered tool stands in it with its version, inputs and outputs; a machine that has not turned made tools on says so
  const line = toolLine(madeTool({ id: 'media-facts', version: 2, name: 'ข้อมูลไฟล์', purpose: 'Reads how long a file is.', inputs: [{ id: 'file', name: 'ไฟล์', about: '', must: true, kind: 'video' }], outputs: [{ id: 'seconds', name: 'วินาที', about: '', kind: 'number' }] }));
  assert.equal(line.split(' · ').slice(0, 4).join(' · '), 'made:media-facts@2 · ข้อมูลไฟล์ · inputs: file [video] (ไฟล์) · outputs: seconds [number] (วินาที)');
  assert.match(meansWords(meansPlain({ runners: {} })), /cannot be built on this machine now \(the owner of this machine has not turned made tools on\)[\s\S]*programs/);
  // a "cannot" that comes with steps and a form is a draft, with what it leaves out said
  const part = readAnswer({ ...RECORDED, result: 'cannot' }, BUILT_TOOLS);
  assert.equal(part.result, 'draft'); if (part.result === 'draft') assert.ok(part.left.some((l) => /speech into text/.test(l)));
  assert.deepEqual(readAnswer({ result: 'cannot', cannot: [{ what: 'โอนเงิน', why: 'ไม่มีทาง', instead: '' }], steps: [], fields: [] }), { result: 'cannot', cannot: [{ what: 'โอนเงิน', why: 'ไม่มีทาง', instead: '' }] });
});

test('nothing is cut without a word: a brief or a skill over the limit is refused with the limit and its size, and nobody is asked', async () => {
  const { got: long, sent } = await asked(RECORDED, () => mine.post('/api/architect/draft', { brief: 'ก'.repeat(20_001) }));
  assert.equal(long.status, 413); assert.match(long.data.error, /20,001 ตัวอักษร เล่าได้ไม่เกิน 20,000/);
  // the door of the app takes a whole skill (1 MB for the Architect's two addresses, app.ts SKILL_BODY; it was 64 KB, and a long Thai skill never reached the limit of its own); the skill's limit answers, in words
  const big = await mine.post('/api/architect/draft', { brief: 'x', skill: { files: [{ name: 'SKILL.md', text: 'a'.repeat(50_000) }, { name: 'references/b.md', text: 'b'.repeat(50_001) }] } });
  assert.equal(big.status, 413); assert.match(big.data.error, /100,001 ตัวอักษร รับได้ไม่เกิน 100,000/);
  const thai = await mine.post('/api/architect/draft', { brief: 'x', skill: { files: [{ name: 'SKILL.md', text: 'ก'.repeat(60_000) }, { name: 'references/b.md', text: 'ข'.repeat(60_001) }] } });
  assert.equal(thai.status, 413); assert.match(thai.data.error, /ไฟล์ "references\/b\.md" ยาว 60,001 ตัวอักษร/, '360 KB of Thai reaches the limit of a file, not the door');
  assert.match((await mine.post('/api/architect/draft', { brief: 'x', skill: { files: [{ name: 'SKILL.md', text: 'ก'.repeat(400_000) }] } })).data.error, /ส่งได้ไม่เกิน 1024 KB/, 'past the door, its limit is said');
  assert.throws(() => briefOf('x', [{ name: 'SKILL.md', text: 'a'.repeat(50_000) }, { name: 'references/b.md', text: 'b'.repeat(50_001) }]), /100,001 ตัวอักษร รับได้ไม่เกิน 100,000/);
  assert.match((await mine.post('/api/architect/draft', { brief: 'x', skill: { files: [{ name: 'notes.md', text: 'a' }] } })).data.error, /ต้องมีไฟล์ SKILL\.md/);
  assert.match((await mine.post('/api/architect/draft', { brief: 'x', skill: { files: [{ name: '../SKILL.md', text: 'a' }] } })).data.error, /ชื่อไม่ถูก/);
  assert.equal(sent.length, 0);
});

test('a source file:<step>.<output> is bound to the step by its name and checked against what its tool gives; a wanted tool stays known through a change by chat', () => {
  const step = (o: object) => ({ where: 'app', orders: '', thai: '', rules: [], asks: [], sorts: [], fails: 'stop', answer: '', tool: '', from: '', with: [], settings: {}, put: 'facts', outputs: [], ...o });
  const s = shapeOf({ ...RECORDED, steps: [...RECORDED.steps.slice(0, 3), step({ name: 'Find quiet spans again', kind: 'tool', tool: 'wanted:find-quiet', with: [{ input: 'recording', from: 'file:Make the new version.export' }, { input: 'least_seconds', from: 'file:s1.spans' }] })] }, BUILT_TOOLS);
  assert.deepEqual(s.steps[3].with, { recording: 'file:s3.export', least_seconds: 'file:s1.spans' });
  assert.deepEqual(s.lacks.filter((l) => /อ่านไฟล์/.test(l)), ['ขั้น "Find quiet spans again" อ่านไฟล์ s1.spans เป็น "least_seconds" แต่"spans" ของขั้น "Find quiet spans" ไม่ใช่ไฟล์ (อ่านเป็น fact:spans)']);
  // a change of the step that waits for a tool: the tool is known from the spec the step carries, and stays a hole
  const changed = layOps({ steps: s.steps, fields: s.fields, cases: [] }, [{ op: 'change-step', target: 's1', step: { ...RECORDED.steps[0], name: 'Find long quiet spans' } }]);
  assert.deepEqual([changed.rows[0].refused, changed.draft.steps[0].tool, changed.draft.steps[0].name], [null, 'wanted:find-quiet', 'Find long quiet spans']);
  assert.ok(changed.lacks.some((l) => /Find long quiet spans" ใช้เครื่องมือที่ยังไม่มี/.test(l)));
});

test('a source fact:<name of an output> is bound to its id, the nearest step first; one that no step gives is a lack; a long field a tool reads as json holds as much as a form can', () => {
  const port = (id: string, name: string, kind: string) => ({ id, name, kind }), tools = [
    { id: 'made:scan@1', name: 'Scan', in: [port('words', 'Words', 'json'), port('note', 'Note', 'text')], outs: [port('scan', 'Scan result', 'json')] },
    { id: 'made:plan@1', name: 'Plan', in: [port('from', 'From', 'json')], outs: [port('plan', 'Plan', 'json')] }] as any;
  const steps: any[] = [{ id: 's1', name: 'One', who: 'code', kind: 'tool', tool: 'made:scan@1', with: { words: 'field:f1', note: 'field:f2' } }, { id: 's2', name: 'Two', who: 'code', kind: 'tool', tool: 'made:plan@1', with: { from: 'fact: scan RESULT' } }, { id: 's3', name: 'Three', who: 'code', kind: 'tool', tool: 'made:plan@1', with: { from: 'fact:nothing' } }];
  const fields: any[] = [{ id: 'f1', name: 'Words', kind: 'long', max: 4000 }, { id: 'f2', name: 'Note', kind: 'long', max: 4000 }];
  factSources(steps, tools); roomForData(steps, fields, tools);
  assert.deepEqual([steps[1].with.from, steps[2].with.from], ['fact:scan', 'fact:nothing']);
  assert.deepEqual(fields.map((f) => f.max), [20_000, 4000]);
  const lacks = lacksOf(steps, fields, tools); assert.equal(lacks.length, 1); assert.match(lacks[0], /Three[\s\S]*nothing/);
});

test('an AI step waits for a note only when one is needed: none in the project and none wanted, it reads none; a note that is wanted or there, it reads them all; a change by chat keeps what a step reads', () => {
  const ai = (o = {}) => ({ id: 's1', name: 'Judge', who: 'ai', kind: 'ai', does: 'Judge it.', notes: ['*'], ...o }), read = (d: any) => d.steps[0].notes;
  assert.deepEqual([read(noNotes({ steps: [ai()], notes: [] }, [])), read(noNotes({ steps: [ai()], notes: [{ name: 'Price list' }] }, [])), read(noNotes({ steps: [ai()], notes: [] }, ['Policy']))], [[], ['*'], ['*']]);
  const step = { ...RECORDED.steps[1], name: 'Judge again' };
  assert.equal(step.kind, 'ai');
  const by = (notes: string[]) => layOps({ steps: [ai({ notes })], fields: [], cases: [] }, [{ op: 'change-step', target: 's1', step }, { op: 'add-step', after: 's1', step }]).draft.steps.map((s: any) => s.notes);
  assert.deepEqual([by([]), by(['*']), by(['price'])], [[[], []], [['*'], ['*']], [['price'], ['*']]]);
});

test('an answer in the form of contract 1 is still read: its wanted tool, with words for inputs and code of its own, becomes a spec of text inputs, and its code is not used', () => {
  const s = shapeOf({ ...RECORDED, steps: RECORDED.steps.slice(1, 2), wanted: [{ name: 'Word count', inputs: ['text'], outputs: ['count'], code: 'def run(inputs):\n  return {}', tests: ['a b → 2'] }] }, BUILT_TOOLS);
  assert.deepEqual(s.wanted.map((w) => [w.id, w.inputs, w.outputs.map((o) => o.kind), w.from]), [['word-count', [{ id: 'in_1', name: 'text', about: '', kind: 'text', must: true }], ['text'], 1]]);
  assert.ok(s.dropped.some((x) => /แบบเก่า[\s\S]*Tool Builder เขียนโค้ดเอง/.test(x)));
  // what cannot be is said, never mended: a package, a program this machine does not name
  const w = shapeOf({ ...RECORDED, wanted: [{ ...RECORDED.wanted[0], programs: ['ffmpeg', 'whisper'], packages: ['numpy'] }] }, BUILT_TOOLS).wanted[0];
  assert.deepEqual([w.programs, w.refused.length], [['ffmpeg'], 2]); assert.match(w.refused.join(' '), /whisper[\s\S]*numpy/);
});

test('after a person registers the tool, the step that waited for it names the registered version, by code and without an AI; it then stands in the list the Architect is told', async () => {
  const d = shapeOf(RECORDED, BUILT_TOOLS), id = mine.project!, project = app.context.projects().find((p) => p.id === id)!, company = companyOf(app.context.db, id)!, owner = app.context.db.prepare("SELECT id FROM users WHERE username = 'builder2'").get() as { id: number };
  await layFiles(app.maker!, id, { 'draft/flow.json': { steps: d.steps }, 'draft/form.json': { fields: d.fields } });
  assert.equal((await mine.post('/api/architect/bind', { tool: 'made:find-quiet@1' })).status, 409, 'nothing that is not registered is bound');
  // the registry of the core, as a press of "put into the registry" leaves it; the registered version has one input more than was asked for
  const w = RECORDED.wanted[0], spec = { form: 'touchstone.tool/1', id: w.id, version: 1, name: w.name, purpose: w.purpose, inputs: [...w.inputs, { id: 'margin', name: 'Margin', about: 'seconds kept', must: true, kind: 'number' }], outputs: w.outputs, language: 'python', runtime: '3.12.8', programs: [], packages: [], limits: { seconds: 60, memoryMb: 512, outMb: 256 }, tests: [] };
  addTool(app.context.db, company, id, owner.id, spec as never, 'find quiet spans'); markRegistered(app.context.db, company, w.id, 1, owner.id);
  const sent = fakeAi(app, () => ({})), b = ok(await mine.post('/api/architect/bind', { tool: 'made:find-quiet@1' })); sent.restore();
  assert.equal(sent.sent.length, 0, 'no AI is asked');
  assert.deepEqual(b.rows.map((r: any) => r.words), ['ขั้น "Find quiet spans" ใช้ made:find-quiet@1 ที่ลงทะเบียนแล้ว · ต้องบอกว่า margin มาจากไหน']);
  const flow = ok(await mine.get(`/api/project-files/${id}`)).files['draft/flow.json'].value.steps;
  assert.deepEqual([flow[0].tool, flow[0].with, 'wanted' in flow[0], flow[2].tool], ['made:find-quiet@1', { recording: 'field:f1', least_seconds: 'text:1.2', margin: '' }, false, 'wanted:keep-spans']);
  assert.ok(b.lacks.some((l: string) => /"Margin" มาจากไหน/.test(l)) && b.lacks.some((l: string) => /Make the new version" ใช้เครื่องมือที่ยังไม่มี/.test(l)), 'the new input and the other hole are still named');
  assert.ok(toolLine(meansOf({ ...app.context, project }).tools.find((t) => t.id === 'made:find-quiet@1')!).startsWith('made:find-quiet@1 · Find quiet spans · inputs: recording [video]'), 'the Architect is told of it from now on');
});
