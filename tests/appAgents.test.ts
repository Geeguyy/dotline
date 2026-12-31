// The app's own agents. First of all the proof that taking their orders out of the code changed nothing: with version 1 every question is, letter by letter, what commit ca32777 sent.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { agentsHere, hideOrders, partsOf, printOf, withCode } from '../server/appAgents/shelf.ts';
import { questionsOf } from './fakes/agentQuestions.ts';
import { startTestApp } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); });
after(async () => { await app.stop(); });

test('version 1 asks what the code asked before: every question the app still asks, letter by letter, and none is missing', async () => {
  // the Architect's questions changed on purpose with its contract (2, made tools: CONTRACT-TOOLS.md; 3, outputs of the workflow: lab-link gate B, only the form of the answer differs from 2; again for who approves and how a case ends, and on 30 Dec (P0) for the word field:<name> of the check "contains", the form alone, and older answers still read; the same day for output:<name>:<word> of a case, and what stops a workflow; and with ONCE for decide, ability, who does the work in <means>, and what a "no" at a gate does): those are held against the record of the contract in use, written when that change was made; every other agent against ca32777
  const read = (f: string) => JSON.parse(fs.readFileSync(new URL(`./fixtures/app-agents/${f}`, import.meta.url), 'utf8')), second = read('asked-architect-contract-3.json') as any[], now = await questionsOf(app);
  const NO_LONGER = ['brain-ask', 'brain-quiz', 'brain-grade', 'propose', 'group']; // their pages went out with the older app
  let n = 0; const was = (read('asked-at-ca32777.json') as any[]).map((q) => (q.purpose === 'architect' ? second[n++] : q)).filter((q) => !NO_LONGER.includes(q.purpose));
  assert.equal(n, second.length, 'the record of contract 3 holds every question of the Architect');
  assert.deepEqual(now.map((q) => `${q.where} ${q.purpose}`), was.map((q: any) => `${q.where} ${q.purpose}`));
  // changed on purpose on 31 Dec: a rule the AI reads is judged beside the notes its step read, each with its version, and which of them that step says it used (server/steps/made.ts judgeNotes). Only those words are new in these three questions; all the rest stands letter by letter
  const judged = was.filter((q: any) => q.purpose === 'judge' && q.prompt.includes('<notes>\n[[ลาป่วย]]\n')); assert.equal(judged.length, 3);
  for (const q of judged) q.prompt = q.prompt.replace('<notes>\n[[ลาป่วย]]\n', '<notes> holds what the step "ตอบจากโน้ต" read for this reply, each note with its version. It says it used: [[ลาพักร้อน]].\n\n<notes>\n[[ลาป่วย]] (version 70c1d8c45060d08c)\n').replace('\n[[ลาพักร้อน]]\n', '\n[[ลาพักร้อน]] (version 65f119350b4859ea)\n');
  now.forEach((q, i) => assert.deepEqual(q, was[i], `${q.where} ${q.purpose} (${i})`));
});

test('version 1 is written once: other words in agents/<id>/v1/ would change what work was approved with, so they go into a new version', () => {
  assert.deepEqual(Object.fromEntries(agentsHere().map((a) => [a.id, printOf(withCode(a.id))])), PRINTS);
  for (const a of agentsHere()) assert.deepEqual([Object.keys(withCode(a.id).parts), withCode(a.id).contract], [a.parts, a.contract], a.id);
});
const PRINTS = { architect: '5463e1', english: '492c2d', 'brain-ask': '1fd9a0', 'brain-quiz': '3fec09', propose: 'a44f1a', group: '6c7dc6', judge: 'd2e94b', risk: 'c1c3d5', 'tool-builder': '2ca5c3', 'tool-evaluator': '855b04' };

test('orders are read part by part, and are never quoted to a person', () => {
  assert.deepEqual(partsOf('## part: a\none\n\ntwo\n\n## part: b-c\nthree\n'), { a: 'one\n\ntwo', 'b-c': 'three' });
  const { system } = withCode('risk').parts, shown = hideOrders(`คำสั่งระบบ:\n${system}\n\nข้อความที่ส่ง:\nของแตก`);
  assert.ok(!shown.includes('You sort one customer message') && shown.includes('ของแตก') && shown.includes('“อ่านความเสี่ยงของข้อความ” รุ่น 1'));
});
