// P1-B, part B: what was meant. The failures of the owner's own workspace (tests/fixtures/p1bFailures.json holds the drafts and the raw answers as they came), given back by the pretend AI; what the prompt holds; and "remember this".
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { makeOperator } from '../server/operator.ts';
import { noteIn } from '../server/studio/meant.ts';
import { startTestApp, type Client } from './helpers.ts';
import { CHANGE } from './fakes/workflowAnswers.ts';
// @ts-ignore the pages are plain JavaScript
import { questionsOf, choicesIn } from '../studio/context/talk.js';

const F = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'fixtures', 'p1bFailures.json'), 'utf8')), FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(12).toString('hex');
let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 500)); return r.data; };
const home = (f: string) => path.join(app.context.config.localDir, 'ai', 'claude', 'home', f), asked = () => !fs.existsSync(home('asked.jsonl')) ? [] : fs.readFileSync(home('asked.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l).said as string);
const says = (change: object, fill: unknown[] = []) => { fs.writeFileSync(home('answer-change.json'), JSON.stringify(change)); fs.writeFileSync(home('answer-fill.json'), JSON.stringify(fill)); };
const see = async (id: string) => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id), last = async (id: string) => (await see(id)).thread.at(-1);
const dir = (id: string) => app.context.projects().find((p) => p.id === id)!.dir, notes = (id: string) => { const d = path.join(dir(id), 'brain'); return fs.existsSync(d) ? fs.readdirSync(d).filter((f) => f.endsWith('.md')) : []; };
const talk = (id: string, words: string, more = {}) => me.in(id).post('/api/architect/talk', { words, intent: 'auto', ...more });
/** everything of the project but the talk */
const drafted = (id: string) => (fs.readdirSync(dir(id), { recursive: true }) as string[]).filter((f) => !/talk\.json$/.test(f) && fs.statSync(path.join(dir(id), f)).isFile()).sort().map((f) => `${f}\n${fs.readFileSync(path.join(dir(id), f), 'utf8')}`);
const EMPTY = { questions: [], cannot: [], ops: [], wanted: [] }, op = F.quiz.ops[0], blank = { ...op, field: { ...op.field, name: '', kind: 'text', options: [] } };
async function project(of: { draft: any; canvas?: any }, kind = 'workflow'): Promise<string> {
  const id = ok(await me.post('/api/projects', { name: `Case ${crypto.randomBytes(3).toString('hex')}`, about: '', from: 'draft', kind })).id as string, put = (f: string, v: object) => { fs.mkdirSync(path.join(dir(id), 'draft'), { recursive: true }); fs.writeFileSync(path.join(dir(id), 'draft', f), JSON.stringify({ formatVersion: 1, ...v })); };
  put('flow.json', { steps: of.draft.steps, outputs: of.draft.outputs ?? [] }); put('form.json', { fields: of.draft.fields }); put('cases.json', { cases: of.draft.cases }); if (of.canvas) put('canvas.json', of.canvas); return id;
}
before(async () => {
  app = await startTestApp({ latest: true, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'codex.mjs'), claudeTokenFile: null, codexHome: null, aiOperator: 'test', realCallShare: 200, pretendAi: true });
  makeOperator(app.context.db, { username: 'test.operator', password: PASS, owner: 'owner', engineer: 'builder' }); me = app.anonymous(); ok(await me.post('/api/login', { username: 'test.operator', password: PASS })); ok(await me.post('/api/owner/ai-connection/connect', { provider: 'claude' })); fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok');
  for (let i = 0; i < 100; i += 1) { if (ok(await me.get('/api/owner/ai-connection')).providers.find((p: any) => p.id === 'claude').state === 'connected') break; await new Promise((r) => { setTimeout(r, 40); }); }
  ok(await me.post('/api/session/role', { role: 'engineer' }));
});
after(() => app.stop());

test('(a) a rule in a change goes into the step, its check and its cases: no Brain note is asked for, none is taken, nothing waits for an approval', async () => {
  for (const words of ['ลดเหลือไม่เกิน 100 ตัวอักษร และห้ามใช้คำว่า amazing', 'Keep it under 100 characters and never say amazing.', 'The tone must always be polite.']) {
    const id = await project(F.course), tone = F.course.draft.steps.find((s: any) => s.id === 'tone'), add = CHANGE.ops[0] as any;
    says({ ...EMPTY, result: 'change', say: 'Shorter, and without the word.', ops: [{ ...add, after: tone.id }] }, [{ goal: { text: '', from: '' }, purposes: [], evidence: [], capabilities: [], rules: [], steps: [], fields: [], outputs: [], cases: [], notes: [{ name: 'Rules', steps: ['tone'], lines: [words] }], skills: [], unknown: [] }]);
    const was = asked().length; ok(await talk(id, words)); const item = await last(id), mine = asked().slice(was);
    assert.equal(item.type, 'proposal'); assert.deepEqual(item.fill?.words ?? [], [], words); assert.ok(!mine.slice(1).some((p) => /standing rule/.test(p)), 'the fill asks for no note'); assert.match(mine[0], /keeps no note or Skill for such a rule/);
    assert.ok(!(item.fill?.left ?? []).some((r: any) => /approval of the/.test(r.text)));
  }
  // asked for in words, it still comes
  const id = await project(F.course); says({ ...EMPTY, result: 'change', say: 'x', ops: [{ ...(CHANGE.ops[0] as any), after: 'tone' }] }, [{ notes: [{ name: 'Rules', steps: ['tone'], lines: ['never say amazing'] }] }]); ok(await talk(id, 'Add a check, and keep this as a project note: never say amazing')); assert.equal((await last(id)).fill.words.length, 1);
});

test('(b) the recorded “fix” of a PDF: another kind of file and tools nobody has are not shown as a proposal. The person is told why and asked, in their language; their yes lets it through, another wording does not', async () => {
  const id = await project(F.invoice, 'app'), was = drafted(id); says(F.pdfToImage); let n = asked().length;
  ok(await talk(id, 'งั้นแก้ให้ใส่ได้หน่อย')); let x = await last(id); assert.deepEqual([x.type, x.asks], ['words', true]); assert.equal((await see(id)).thread.filter((i: any) => i.type === 'proposal').length, 0); assert.deepEqual(drafted(id), was); assert.equal(asked().length, n + 1, 'no call more');
  const q = questionsOf(x.text); assert.equal(q.qs.length, 1); assert.deepEqual(q.qs[0].options, ['ใช่ รับภาพแทน', 'ไม่ คง PDF ไว้']); assert.match(q.lead, /ไม่รองรับ PDF/); assert.match(q.lead, /ยังไม่มีใครสร้าง.*อ่านภาพใบแจ้งหนี้/); assert.match(q.lead, /ยังไม่ได้แก้อะไร/);
  const p = asked()[n]; assert.match(p, /FILES: a form takes image, video, sound, table and no other kind \(no PDF/); assert.match(p, /“Supplier invoice” takes PDF/); assert.match(p, /TOOLS THAT ARE HERE, and there is no other/); assert.match(p, /is a different requirement and no mend/);
  ok(await talk(id, 'just make it work please')); x = await last(id); assert.equal(x.type, 'words'); assert.match(x.text, /Shall “Supplier invoice” take an image instead of PDF\? \(Yes, take an image \/ No, keep PDF\)/); // the same doubt in other words, and in English
  ok(await talk(id, 'Yes, take an image')); assert.match(asked().at(-2)! + asked().at(-1)!, /Shall “Supplier invoice” take an image instead of PDF/); assert.equal((await last(id)).type, 'proposal');
  // named by the person themself, there is nothing to ask of the kind
  const two = await project(F.invoice, 'app'); says({ ...F.pdfToImage, ops: F.pdfToImage.ops.slice(0, 1) }); ok(await talk(two, 'Let it take a photo instead of the PDF')); assert.equal((await last(two)).type, 'proposal');
});

test('(c) a quiz stays in the talk: the recorded input becomes the question with its choices, and an answer with choices is one too, as brackets or as a list; nothing of the project is written', async () => {
  const id = await project(F.course), was = drafted(id); says(F.quiz); ok(await talk(id, 'ask me question 1+1\nand i need multiple choice to pick to answer')); let x = await last(id);
  assert.deepEqual([x.type, x.asks, x.text], ['words', true, 'What is 1 + 1? (1 / 2 / 3)']); assert.deepEqual(questionsOf(x.text).qs[0].options, ['1', '2', '3']); assert.deepEqual(drafted(id), was); assert.match(asked().at(-1)!, /never made into an input or a step/);
  for (const say of ['Here is one. Which is the capital of Thailand? (Bangkok / Chiang Mai / Phuket)', 'Which is the capital of Thailand?\nA) Bangkok\nB) Chiang Mai\nC) Phuket']) { says({ ...EMPTY, result: 'answer', say }); ok(await talk(id, 'ลองทดสอบความรู้ฉันหน่อย')); x = await last(id); assert.deepEqual([x.type, x.asks], ['words', true]); assert.deepEqual(questionsOf(x.text).qs.at(-1).options, ['Bangkok', 'Chiang Mai', 'Phuket']); }
  says({ ...EMPTY, result: 'answer', say: 'Right, it is Bangkok.' }); ok(await talk(id, 'Bangkok')); assert.match(asked().at(-1)!, /capital of Thailand/); x = await last(id); assert.equal(x.asks, false); assert.deepEqual(drafted(id), was);
  // an input that was asked for as an input is a proposal as before
  says(F.quiz); ok(await talk(id, 'Add an input with the question what is 1+1')); assert.equal((await last(id)).type, 'proposal'); assert.equal(choicesIn('It has 3 steps:\n- a\n- b'), false);
});

test('(d) the round before the latest: its own cases, version and what changed since stand in what the Architect is given, in Ask too', async () => {
  const id = await project(F.course), { db } = app.context, user = (db.prepare('SELECT owner_id AS id FROM projects WHERE id = ?').get(id) as any).id, held = (n: number, must: string) => ({ id: `C-${n}`, name: `Case ${n}`, message: 'x', must: [must] });
  const round = (run: string, at: string, saved: number | null, most: number, bad: number[]) => { db.prepare("INSERT INTO studio_tests (id, project, by_user, at, ended_at, state, revision, print, version, most, saved, step, via) VALUES (?, ?, ?, ?, ?, 'done', ?, 'p', ?, 0, ?, NULL, NULL)").run(run, id, user, at, at, `rev-${run}`, JSON.stringify({ flow: { steps: [{ id: 'len', name: 'Length', check: [{ rule: 'length', max: most }] }] } }), saved); [1, 2, 3].forEach((n) => db.prepare("INSERT INTO studio_test_cases (run, n, held, state, ok, why) VALUES (?, ?, ?, 'done', ?, ?)").run(run, n, JSON.stringify(held(n, 'a')), bad.includes(n) ? 0 : 1, bad.includes(n) ? `why ${run}-${n}` : null)); };
  round('T-OLD', '2026-12-28T01:00:00.000Z', 1, 60, [2, 3]); round('T-NEW', '2026-12-29T01:00:00.000Z', 2, 80, [1]);
  says({ ...EMPTY, result: 'answer', say: 'Case 2 and Case 3.' }); fs.writeFileSync(home('answer-ask.json'), JSON.stringify({ answer: 'Case 2 and Case 3.' }));
  for (const intent of ['auto', 'ask']) {
    ok(await talk(id, 'Which cases failed in the round before the latest, and what changed?', { intent })); const p = asked().at(-1)!, two = p.slice(p.indexOf('ROUND 2, the round before the latest: T-OLD')), one = p.slice(p.indexOf('ROUND 1, the latest: T-NEW'), p.indexOf('ROUND 2'));
    assert.match(two, /saved version V1, done, 1 of 3 right/); assert.match(two, /C-2 “Case 2”: why T-OLD-2[\s\S]*C-3 “Case 3”: why T-OLD-3/); assert.ok(!two.slice(0, 500).includes('T-NEW-1')); assert.match(one, /V2[\s\S]*why T-NEW-1[\s\S]*Changed between round 2 and this one:[\s\S]*step “Length”: check was .*60.*became .*80/);
  }
});

test('(e) taking an input away that a line stands on: the line is named, the Architect is asked once more; what still does not hold stays refused, and nothing is written', async () => {
  const id = await project(F.invoice), was = drafted(id), n = asked().length; says({ ...EMPTY, result: 'change', say: 'Taken away.', ops: [{ ...blank, op: 'remove-field', target: 'pdf' }] });
  ok(await talk(id, 'Take Supplier invoice away')); const x = await last(id), again = asked().slice(n).filter((p) => p.includes('WHAT THE APP REFUSED')); assert.equal(again.length, 1); assert.match(again[0], /- Read PDF text: .*\n- Supplier invoice: This takes away “Supplier invoice”/); // the drawn line goes with its input (part A); what the step reads does not, and that is named with both its ends
  assert.equal(x.type, 'proposal'); assert.ok(x.wrong.some((w: any) => w.step === 'read' && w.code === 'unbound')); assert.ok(x.wrong.some((w: any) => /“Supplier invoice”/.test(w.words))); const r = await me.in(id).post('/api/architect/decide', { run: x.run, what: 'apply', print: x.base }); assert.deepEqual([r.status, r.data.code], [409, 'proposal_invalid']); assert.match(r.data.error, /Read PDF text/); assert.deepEqual(drafted(id), was);
});

test('(e) as the real Architect answered on 30 December: the input and all that reads it taken away at once. What a person wrote on them is still kept from a proposal, and the refusal says what the person can do', async () => {
  const id = await project(F.invoice), was = drafted(id), d = F.invoice.draft, gone = (o: string, target: string) => ({ ...blank, op: o, target }); says({ ...EMPTY, result: 'change', say: 'Taken away with what reads it.', ops: [gone('outputs', ''), ...d.cases.map((c: any) => gone('remove-case', c.id)), ...[...d.steps].reverse().map((s: any) => gone('remove-step', s.id)), gone('remove-field', 'pdf')] });
  const n = asked().length; ok(await talk(id, 'Take Supplier invoice away')); const again = asked().slice(n).filter((p) => p.includes('WHAT THE APP REFUSED')), x = await last(id); assert.equal(again.length, 1); assert.match(again[0], /a person wrote on it, so a proposal cannot\. The person can: choose “Supplier invoice” on the canvas and press Delete/);
  const r = await me.in(id).post('/api/architect/decide', { run: x.run, what: 'apply', print: x.base }); assert.equal(r.status, 409); assert.match(r.data.error, /press Delete/); assert.deepEqual(drafted(id), was);
});

const NOTE = '<remember>\ntitle: Product claims\nkind: constraint\nrenews: nothing\nDo not invent discounts or product claims.\n</remember>', press = (id: string, body: object, who = me) => who.post(`/api/studio/projects/${id}/note`, body);
test('remember this: a card and nothing written; Cancel writes nothing; Save & approve makes one approved note; a second one finds the first and renews it', async () => {
  const id = await project(F.course), was = drafted(id); says({ ...EMPTY, result: 'answer', say: `I would keep this rule.\n${NOTE}` }); ok(await talk(id, 'Save this rule to Brain: no invented discounts or claims')); let x = await last(id);
  assert.deepEqual([x.text, x.note.name, x.note.kind, x.note.text, x.note.state, x.note.renews, x.note.approver], ['I would keep this rule.', 'Product claims', 'constraint', 'Do not invent discounts or product claims.', 'open', null, null]); assert.deepEqual(drafted(id), was); assert.deepEqual(notes(id), []);
  ok(await press(id, { run: x.run, what: 'cancel' })); assert.deepEqual(drafted(id), was); assert.equal((await last(id)).note.state, 'cancelled'); assert.equal((await press(id, { run: x.run, what: 'save', name: 'a', text: 'b' })).data.code, 'note_closed');
  ok(await talk(id, 'จำกฎนี้ไว้', { of: (await see(id)).thread[0].id })); assert.match(asked().at(-1)!, /THE MESSAGE THE PERSON POINTS AT \([^)]*\): Save this rule to Brain: no invented/); x = await last(id); ok(await press(id, { run: x.run, what: 'save', name: x.note.name, kind: x.note.kind, text: x.note.text }));
  assert.deepEqual(notes(id), ['Product claims.md']); let page = ok(await me.in(id).get('/api/notes')).notes; assert.equal(page.length, 1); assert.ok(page[0].history.at(-1).approved, 'the press is the approval'); assert.match(page[0].source, /^chat · constraint · /); assert.equal((await last(id)).note.state, 'saved');
  { const at = ok(await me.in(id).get('/api/notes')).notes[0].id; ok(await talk(id, 'Is this still right?', { intent: 'ask', of: `brain:${at}` })); assert.match(asked().at(-1)!, /THE NOTE THE PERSON POINTS AT “Product claims”: Do not invent discounts/); assert.equal((await talk(id, 'x', { intent: 'ask', of: 'brain:none' })).data.code, 'note_gone'); }
  says({ ...EMPTY, result: 'answer', say: `It says more now.\n${NOTE.replace('nothing', 'Product claims').replace('claims.\n<', 'claims. Prices come from the list.\n<')}` }); ok(await talk(id, 'remember this too')); x = await last(id); assert.equal(x.note.renews, 'Product claims'); assert.equal(x.note.near[0].text, 'Do not invent discounts or product claims.');
  assert.equal((await press(id, { run: x.run, what: 'save', name: 'Product claims', text: 'x' })).data.code, 'note_there'); assert.equal((await press(id, { run: x.run, what: 'save', renews: 'Product claims', seen: 'old', text: 'x' })).data.code, 'note_moved');
  ok(await press(id, { run: x.run, what: 'save', kind: 'constraint', renews: 'Product claims', seen: x.note.near[0].seen, text: x.note.near[0].to })); page = ok(await me.in(id).get('/api/notes')).notes; assert.equal(page.length, 1); assert.deepEqual([page[0].history.length, page[0].text], [2, 'Do not invent discounts or product claims. Prices come from the list.']);
});
test('whoever may not approve: the words wait as a draft, no note is there, and the approver is named', async () => {
  const id = await project(F.course); says({ ...EMPTY, result: 'answer', say: NOTE }); ok(await talk(id, 'remember this')); const x = await last(id), { db } = app.context, mine = (db.prepare('SELECT owner_id AS id FROM projects WHERE id = ?').get(id) as any).id, other = (db.prepare("SELECT id FROM users WHERE role = 'builder' AND active = 1 AND id <> ? AND company_id = (SELECT company_id FROM projects WHERE id = ?) LIMIT 1").get(mine, id) as any).id;
  db.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?, ?, 'builder') ON CONFLICT(project_id, user_id) DO UPDATE SET role = 'builder'").run(id, mine); db.prepare('UPDATE projects SET owner_id = ? WHERE id = ?').run(other, id);
  assert.ok((await last(id)).note.approver); const r = ok(await press(id, { run: x.run, what: 'save', name: 'Product claims', kind: 'constraint', text: 'Do not invent.' })); assert.equal(r.state, 'proposed'); assert.ok(r.approver); assert.deepEqual(notes(id), []); assert.equal(ok(await me.get(`/api/studio/projects/${id}/words`)).words[0].name, 'Product claims');
});
test('the block of a note: half written it offers nothing, and it is never shown as words', () => {
  assert.deepEqual(noteIn('Yes.\n<remember>\ntitle: A\n</remember>'), { text: 'Yes.', note: null }); assert.equal(noteIn('Yes. <remember>title: A/B\nkind: law\nrenews:\nWords').note!.kind, 'note'); assert.equal(noteIn('Plain').note, null);
});
