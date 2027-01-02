// Why a step did not pass is told in English, on the pages and over MCP: every end of every rule and built-in tool is run here, and every text of the tools a company makes or connects is looked up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import './helpers.ts'; // the app first: its files know each other in a circle
import { BUILT_IN, builtIn } from '../server/steps/builtIn.ts';
import { checkRule, type Rule, type Seen } from '../server/steps/rules.ts';
import { givenWords, lackWords, testWords } from '../studio/live/english.js';

const THAI = /[\u0E00-\u0E7F]/, english = (all: string[]) => assert.deepEqual(all.map((t) => [t, testWords(t)]).filter(([, e]) => THAI.test(e)), []);
const seen = (answer: string, more: Partial<Seen> = {}): Seen => ({ answer, input: {}, message: '', notes: {}, named: [], names: { f1: 'Cuts', f2: 'Keep' }, ...more }), PRICES = { Prices: { text: 'Lamp 500 baht, desk 1200 baht' } };
const rule = (r: Rule, ...x: Parameters<typeof seen>) => checkRule(r as any, seen(...x)).detail;
const rows = (answer: string, input: Record<string, string>, apart = false) => rule({ rule: 'timed-rows', within: 'f1', ...(apart ? { apart: 'f2' } : {}) }, answer, { input });
/** what each rule says at each of its ends */
const RULES: Record<Rule['rule'], string[]> = {
  banned: [rule({ rule: 'banned', words: ['free'] }, 'It is free'), rule({ rule: 'banned', words: ['free'] }, 'No')],
  contains: [rule({ rule: 'contains', words: ['tea'] }, 'coffee'), rule({ rule: 'contains', words: ['tea'] }, 'tea'), rule({ rule: 'contains', words: ['field:f1'] }, 'x', { input: { f1: 'A 12' } })],
  length: [rule({ rule: 'length', max: 5 }, 'too long'), rule({ rule: 'length', max: 50, min: 9 }, 'short'), rule({ rule: 'length', max: 50 }, 'right'), rule({ rule: 'length', max: 50 }, '')],
  'fields-present': [rule({ rule: 'fields-present', fields: ['f1'] }, ''), rule({ rule: 'fields-present', fields: ['f1'] }, '', { input: { f1: 'x' } })],
  'names-a-note': [rule({ rule: 'names-a-note' }, 'x'), rule({ rule: 'names-a-note' }, 'x', { named: ['Nowhere'] }), rule({ rule: 'names-a-note' }, 'x', { named: ['Prices'], notes: PRICES })],
  'only-listed': (['price', 'number'] as const).flatMap((what) => [['It costs 700 baht'], ['It costs 500 baht'], ['Nothing']].map(([a]) => rule({ rule: 'only-listed', note: 'Prices', what }, a, { notes: PRICES }))).concat(rule({ rule: 'only-listed', note: 'Prices' }, 'x')),
  'same-numbers': [rule({ rule: 'same-numbers' }, 'Order 777888', { input: { f1: '100245' } }), rule({ rule: 'same-numbers' }, 'Order 777888'), rule({ rule: 'same-numbers' }, 'Order 100245', { input: { f1: '100245' }, message: '100245' }), rule({ rule: 'same-numbers' }, 'No number')],
  'timed-rows': [rows('hello', { f1: '0-20' }), rows('1-2', { f1: 'none' }), rows('30-40', { f1: '0-20' }), rows('1-5\n4-8', { f1: '0-20' }), rows('1-5\n6-8', { f1: '0-20' }), rows('1-5', { f1: '0-20', f2: '3-4' }, true), rows('1-2', { f1: '0-20', f2: '3-4' }, true), rows('', { f1: '0-20' })],
  'ai-reads': [],
};
test('every rule of a check says in English why it passed or did not', () => { english(Object.values(RULES).flat()); assert.equal(testWords(RULES['same-numbers'][3]), 'It gives no long number'); });

const run = (id: string, given: Record<string, string>, set: object = {}) => { const r = builtIn(id)!.run(given, set as any, new Date('2026-12-31T09:00:00Z'), 'en'); return [r.said, ...r.lines.map(([k, v]) => `${k}: ${v}`)]; };
const HOW = ['<=', '<', '>=', '>', '='], FINDS = [{ name: 'Model', take: 'model', must: true }, { name: 'Price', take: 'price', must: true }], TABLE = { table: 'Code,Price\nA1,500', key: 'Code' };
const TOOLS: Record<string, string[]> = {
  today: run('today', {}),
  extract: [...run('extract', { text: 'hello' }, { finds: FINDS }), ...run('extract', { text: 'FTKM12 at 500 baht' }, { finds: FINDS }), ...run('extract', { text: 'hello' }, { finds: [{ name: 'Model', take: 'model' }] })],
  'table-lookup': [...run('table-lookup', { value: 'B2' }, TABLE), ...run('table-lookup', { value: 'A1' }, TABLE), ...run('table-lookup', { value: 'A1' }, { ...TABLE, key: 'Nope' })],
  'compare-numbers': [...HOW.flatMap((how) => ['5', '10', '50'].flatMap((left) => run('compare-numbers', { left, right: '10' }, { how }))), ...[['', '1'], ['1', ''], ['0812345678', '1'], ['1', '5k'], ['1 or 2', '3'], ['3', '1 or 2']].flatMap(([left, right]) => run('compare-numbers', { left, right }))],
  'text-rule': [...run('text-rule', { text: '' }), ...run('text-rule', { text: 'fine' })],
};
test('every tool that comes with the app says in English what it did, or why it could not', () => { assert.deepEqual(Object.keys(TOOLS).sort(), BUILT_IN.map((t) => t.id).sort()); english(Object.values(TOOLS).flat()); assert.equal(testWords(run('compare-numbers', { left: '50', right: '10' })[0]), '50 is not at most 10'); assert.equal(testWords('ไม่พบModel, Priceในข้อความ'), 'Not found in the text: Model, Price'); });

/** the texts of a file that can become the reason of a step, each ${…} of them as a word. Only whole ones: a part of a text has its own line in the list above */
const textsOf = (file: string, where: RegExp): string[] => fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).flatMap((l) => [...l.matchAll(new RegExp(`(?:${where.source})(?:'([^']*)'|\`((?:[^\`$]|\\$\\{(?:[^{}\`]|\\{[^{}]*\\})*\\}|\\$(?!\\{))*)\`)`, 'g'))].map((m) => (m[1] ?? m[2]).replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '7'))).filter((t) => THAI.test(t) && !/^(?:ทำเสร็จ|พัง|รหัส 7|7 \(Python .*)$/.test(t)); // no reasons: done, and parts of a text below
test('so do the tools a company made, the systems it connected, and an AI that could not answer', () => {
  const made = [...textsOf('server/made/run.ts', /return |no\(|wrong: |error: |\? |: /), ...textsOf('server/made/step.ts', /why: |fails\(at, step, state, /), ...textsOf('server/made/spec.ts', /^  \w+: |=> /).filter((t) => !/^ยังลงทะเบียนไม่ได้|^สิ่งที่กดอนุญาต/.test(t)), ...textsOf('server/made/box.ts', /why: |REFUSE\.\w+ /)], systems = textsOf('server/connectors/connectors.ts', /CallFailed\('[a-z-]+', |why: |: |\? /).filter((t) => !/^(?:ในโปรเจกต์|ตารางในโปรเจกต์|ระบบที่อ่านผ่าน|ตั้งใหม่|เอาออก|เหมือนเดิม|ต่อแล้ว)/.test(t));
  const ai = ['claudeApi', 'openaiApi', 'claudeAccount', 'codexAccount'].flatMap((f) => textsOf(`server/ai/${f}.ts`, /new Error\(/)), door = textsOf('server/appAgents/door.ts', /none: /); assert.ok(made.length > 30 && systems.length > 8 && ai.length > 6 && door.length > 2, [made, systems, ai, door].map((x) => x.length).join());
  english([...made, ...systems, ...ai, ...door]);
});
const WHY = 'ไม่มีคำที่ต้องมี: “tea”';
test('what stands around a reason does not keep it from being read: the step it stopped at, a person who approved, the way the step goes on', () => {
  assert.equal(testWords(`ข้อตรวจไม่ผ่าน: ${WHY} · 50 ไม่ได้ไม่เกิน 10`), 'A check did not pass: It lacks words it must have: “tea” · 50 is not at most 10');
  english([`หยุดที่ขั้น "Check": ${WHY}`, 'หยุดที่ขั้น "Check": 50 ไม่ได้ไม่เกิน 10', 'หยุดที่ขั้น "Write": AI ไม่ตอบใน 60 วินาที (หมดเวลา)', 'หยุดที่ขั้น "Write": Claude ไม่ตอบ: หมดเวลา', 'หยุดที่ขั้น "Write" เพราะ AI ไม่ได้ให้คำตอบ', 'AI ไม่ได้ให้คำตอบ (Codex ไม่ตอบ: ไม่บอกเหตุผล)', 'หยุดที่ขั้น "Write": ข้อมูลที่ต้องส่งให้ AI ยาว 90,000 ตัวอักษร เกิน 60,000 ที่ตั้งไว้', `ไม่ผ่าน: ${WHY}`, 'ยังไม่ได้ตัดสิน: AI ไม่ได้บอกเหตุผล', 'ไม่ได้ถามกลับ หยุดที่ขั้น "Check": ร่างว่าง', 'ไม่ได้ถามกลับ ตอบไปเลย: Hello', 'โน้ตที่ให้อ่านไม่มีเรื่องนี้', 'AI ของผู้ใช้ไม่ได้ให้ reply', 'เครื่องมือ "Cut" (made:cut@1): ใช้เวลาเกินที่กำหนด จึงถูกหยุด', 'อ่าน "Stock" ได้ 3 ช่อง', 'เครื่องนี้ยังไม่ได้บอกว่า Python รุ่นที่ใช้อยู่ที่ไหน หรือหาไม่พบ (Python ต้องอยู่ในโฟลเดอร์ของตัวเอง)', 'ข้าม เพราะใช้คำตอบที่ตั้งไว้แล้ว', 'ไม่ติดป้ายไหน', 'Refund: มีคำว่า "refund"',
    ...['จึงใช้คำตอบที่ตั้งไว้', 'จึงส่งให้คนอ่าน', 'จึงข้ามไปขั้นอื่น'].flatMap((end) => [`${WHY} ${end}`, `50 ไม่ได้ไม่เกิน 10 ${end}`, `ไม่มีในตาราง ${end}`])]);
});
test('what a person or an AI wrote stands as it is', () => { for (const t of ['ขอบคุณค่ะ เลข 50 ไม่ได้ผิด', 'ลูกค้าพูดถึงข้อเสนอที่หมดเวลาแล้ว', 'รุ่น: ไม่พบ']) assert.equal(testWords(t), t); assert.equal(testWords('ข้อตรวจไม่ผ่าน: คำตอบไม่สุภาพ'), 'A check did not pass: คำตอบไม่สุภาพ'); assert.equal(testWords('ไม่มีคำที่ต้องมี: “ขอบคุณ”'), 'It lacks words it must have: “ขอบคุณ”');
  assert.equal(givenWords('ไม่มีในตาราง\nกรอกครบ'), 'ไม่มีในตาราง\nกรอกครบ', 'an answer in Thai is no reason of the app'); assert.equal(givenWords('ผ่าน: กรอกครบ', true), 'Passed: All filled in'); });
test('an AI that gives no answer says so in English, whichever account or route was chosen', () => {
  // every text of these files; left out are notes about an answer that did come, and what goes to the AI or to a log
  const LEFT = /^(?:คำตอบที่อัดไว้|ไม่ได้ร่างจาก|เล่นซ้ำ|ทางเข้ม|บัญชี (?:Claude|Codex \(ChatGPT\)) ในเครื่อง$|ตอบไม่ได้|ไม่ตอบ: หมดเวลา$|หมดเวลา|ไม่บอกเหตุผล|7 ไม่มี model 7|7 ไม่มี effort|ไม่มีบัญชีเงิน API|ตัวแทนในเครื่อง$|บัญชีในเครื่อง$|(?:Claude|OpenAI) API \(จ่ายตามใช้\)$|ทางที่เลือกใช้ไม่ได้ตอนนี้: 7)/;
  const all = ['claudeApi', 'openaiApi', 'claudeAccount', 'codexAccount', 'recorded', 'realCalls', 'types'].map((f) => `server/ai/${f}.ts`).concat('server/llm.ts').flatMap((f) => textsOf(f, /new \w+\(|super\(|reason: |\? |: |= /)).filter((t) => !LEFT.test(t) && !/^<|7 <|=<|^codex exec/.test(t)); assert.ok(all.length > 20, String(all.length));
  const plain = [...fs.readFileSync(new URL('../server/ai/connection.ts', import.meta.url), 'utf8').match(/PLAIN: [^{]*\{([^}]*)\}/)![1].matchAll(/'([^']+)'/g)].flatMap(([, t]) => [`Claude ${t}`, `Codex ${t}`]); assert.equal(plain.length, 6);
  const why = [...all, ...plain, 'Claude ไม่ตอบ: ', 'ทางที่เลือกใช้ไม่ได้ตอนนี้: เรียก Claude จริงครบ 5 ครั้งที่ให้ไว้แล้ว · เลือกยี่ห้อหรือทางอื่นแล้วถามใหม่ ระบบไม่สลับไปทางอื่นให้เอง'];
  english(why.flatMap((t) => [t, `ไม่ได้คำตอบ: ${t}`, `หยุดที่ขั้นนี้: ${t}`, `หยุดที่ขั้น "Write": ${t}`, `AI ไม่ได้ให้คำตอบ (${t})`]));
  assert.equal(testWords('ไม่ได้คำตอบ: Claude ตอบไม่ได้'), 'No answer: Claude could not answer'); assert.equal(testWords('หยุดที่ขั้นนี้: หยุดที่ขั้น "Check": ร่างว่าง'), 'It stopped here: It stopped at “Check”: The answer is empty');
});
test('what a draft lacks is said in English, also in a version that was kept without the codes of its faults', () => {
  const draft = { steps: [{ id: 's1', name: 'Look' }], fields: [] }, all = textsOf('server/publish.ts', /\bno\(|\bbad\(|say\(|\? |: /).filter((t) => !/^(?:คน|แผนก|ร่าง$|รุ่น|ที่ 7|ยังไม่ได้เก็บ|ข้อความที่ส่งมา|workflow นี้ไม่มีฟอร์ม|7โดย)/.test(t)); assert.ok(all.length > 45, String(all.length));
  for (const step of ['s1', null]) for (const words of all) { const said = lackWords({ step, words }, draft); assert.ok(!THAI.test(said) && !/undefined/.test(said), `${words} → ${said}`); }
  assert.equal(lackWords({ step: 's1', words: 'ขั้น "Look" ยังไม่ได้เลือก tool' }, draft), 'Step “Look”: its tool is not here.');
});
