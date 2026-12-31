// What the app itself says to an AI is English: fewer tokens for the same order. What people wrote (orders, notes, forms, skills, the customer's words) goes as they wrote it, and is marked as theirs.
// The reply sample's first three versions are locked with Thai orders and stay as they are; its fourth has its orders in English (englishOrders.test.ts).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { agentsHere, withCode } from '../server/appAgents/shelf.ts';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import type { AskRequest } from '../server/llm.ts';
import type { MadeStep } from '../server/steps/made.ts';
import type { Version } from '../server/versions.ts';
import { getVersion } from '../server/versions.ts';
import { executeSteps } from '../server/workflow.ts';
import { projectOf, startTestApp } from './helpers.ts';

const THAI = /[\u0E00-\u0E7F]/;
let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }, { withFourth: true }); });
after(async () => { await app.stop(); });

/** what people wrote stands between marks (<notes>…</notes>) or is taken out by its own words: what is left is what the app says by itself */
const own = (r: AskRequest, theirs: string[]): string => theirs.reduce((t, w) => t.replaceAll(w, ''), `${r.system}\n${r.prompt.replace(/<(\w+)>[\s\S]*?<\/\1>/g, '<$1>')}\n${JSON.stringify(r.schema)}`);
async function sentBy(version: Version, message: string, input: Record<string, string> | undefined, answer: (r: AskRequest) => Record<string, unknown>, more: object = {}) {
  const sent: AskRequest[] = [], context = { ...app.context, project: projectOf(app) };
  const llm = { ...context.llm, ask: async (r: AskRequest) => { sent.push(r); return { answer: answer(r), tokensIn: 1, tokensOut: 1, ms: 1, mode: 'claude-local' as const, brand: 'claude' as const, model: r.model, effort: r.effort, note: '', command: '', sent: { system: r.system, prompt: r.prompt } } as any; } };
  await executeSteps({ ...context, llm }, { message, input, version, passWaits: true, ...more } as any);
  return sent;
}

test('a workflow made on the pages: every kind of question the engine asks is English around the words of people, and asks for the answer in the language of whoever reads it', async () => {
  const steps = [
    { id: 's1', name: 'แยกเรื่อง', kind: 'sort', by: 'ai', orders: 'แยกเรื่องให้หน่อย', sorts: [{ mark: 'ด่วน', words: [] }, { mark: 'ทั่วไป', words: [] }] },
    { id: 's2', name: 'ถามเพิ่ม', kind: 'ask', by: 'ai', orders: 'ถ้าไม่มีวันที่ให้ถาม', asks: [] },
    { id: 's3', name: 'ร่าง', kind: 'ai', orders: 'ตอบสั้น ๆ', notes: ['ลา'], skills: [{ name: 'น้ำเสียง', text: 'สุภาพ' }] },
    { id: 's4', name: 'อ่านทาน', kind: 'check', rules: [{ rule: 'ai-reads', text: 'ไม่สัญญา' }] },
  ] as unknown as MadeStep[];
  const version = { id: 'v1', createdAt: '', createdBy: '', basedOn: null, why: '', formatVersion: 2, notes: { ลา: { hash: 'a', text: '- ปีละ 10 วัน' } }, config: { prompt: '', banned: [], maxLength: 2000, aiCheck: false, aiRule: '', model: 'claude-sonnet-5-6', effort: 'low' }, flow: { name: '', about: '', steps }, form: { schema: 1, fields: [{ id: 'q', name: 'คำถาม', kind: 'long' }] } } as unknown as Version;
  const sent = await sentBy(version, 'คำถาม: ลาได้กี่วัน', { q: 'ลาได้กี่วัน' }, (r) => (r.purpose === 'judge' ? { result: 'pass', reason: 'ok' } : { answer: '10 วัน', known: true, notes: ['ลา'], marks: ['ทั่วไป'], reason: 'ok', questions: [] }));
  assert.deepEqual(sent.map((r) => r.purpose), ['step-sort', 'step-ask', 'step', 'judge']);
  for (const r of sent) {
    const left = own(r, ['ด่วน', 'ทั่วไป']);
    assert.doesNotMatch(left, THAI, `${r.purpose}: ${/[^\n]*[\u0E00-\u0E7F][^\n]*/.exec(left)?.[0]}`);
    assert.match(r.system, /Thai/, `${r.purpose}: the language of the answer is said`);
  }
  assert.ok(sent.some((r) => /ตอบสั้น ๆ/.test(r.prompt) && /ลาได้กี่วัน/.test(r.prompt)), 'the words of people go as they are');
});

test('the English version of the reply sample: with the words of the policy and the customer taken out, no Thai is left, whatever way the message takes', async () => {
  const v4 = getVersion(projectOf(app).workflowDir, 'v4'), answers = (r: AskRequest): Record<string, unknown> => (r.purpose === 'risk' ? { risk: 'normal', reason: 'x' } : { sentences: [{ text: 'สวัสดีค่ะ', source: '' }], draft: 'สวัสดีค่ะ', result: 'pass', reason: 'x', questions: [] });
  let seen = 0;
  for (const message of ['แจกันแตก ขอเงินคืน เลขคำสั่งซื้อ 100245 แนบรูปแล้วค่ะ', 'ร้านเปิดกี่โมงคะ', 'อยากถามเรื่องของขวัญ']) for (const r of await sentBy(v4, message, undefined, answers).catch(() => [])) {
    seen += 1; assert.doesNotMatch(own(r, []), THAI, `${r.purpose} · ${message}: ${/[^\n]*[\u0E00-\u0E7F][^\n]*/.exec(own(r, []))?.[0]}`);
  }
  assert.ok(seen >= 3, `${seen} questions`);
});

test('no instruction in Thai stands in the code that talks to an AI for a made workflow', () => {
  // the words between these files and the AI are in these constants and in what `system` and `parts` are given; everything else in Thai there is for people to read
  const text = fs.readFileSync(path.join(ROOT, 'server/steps/made.ts'), 'utf8');
  assert.equal([...text.matchAll(/^(?:export )?const (FRAME|FROM_NOTES|KEEP|ANSWER|FROM|SORT|ASK|JUDGE)\b/gm)].length, 8);
  for (const [, name, words] of text.matchAll(/const (FRAME|FROM_NOTES|KEEP|ANSWER|FROM|SORT|ASK|JUDGE)\b[^=]*= ([^\n]*)/g)) assert.doesNotMatch(words, THAI, name);
});

// M5: the Architect, and orders put into English
test('what M5 says to an AI is English too: its orders and its schemas', () => {
  const FILES = ['server/architect/draft.ts', 'server/architect/english.ts'];
  for (const file of FILES) {
    const text = fs.readFileSync(path.join(ROOT, file), 'utf8'), said = [...text.matchAll(/^(?:export )?const (SYSTEM|SCHEMA|ORDERS|RULES|BARE|ANSWER|KINDS_SAID)\b[\s\S]*?;$/gm)];
    assert.ok(said.length >= 1, `${file}: ${said.length}`);
    for (const [words, name] of said) assert.doesNotMatch(words, THAI, `${file} ${name}`);
  }
  // the orders themselves are agents/<id>/v1/orders.md. The words Brain has to answer with are Thai, in quotes
  for (const a of agentsHere()) for (const [part, words] of Object.entries(withCode(a.id).parts)) assert.doesNotMatch(words.replace('"ไม่มีใน Brain"', ''), THAI, `${a.id} ${part}`);
});
