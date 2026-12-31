// B0 (lab-link SCOPE-MAP.md): the build team is a plan of positions and a route. The plan of today asks what the fixed order asked (checked against 7f642a1 request by request when it was made);
// the promises of runTeam hold on it and on a plan with two checkers: a draft is never lost, a wrong form is asked once more, time is kept for the Architect, the ceiling, a stop.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { withCode, type Agent } from '../server/appAgents/shelf.ts';
import { defaultTeam, mostCalls, orderOf, teamProblems, type TeamPlan } from '../server/appAgents/slots.ts';
import { CEILING, PLANNED, runTeam, type Filled } from '../server/appAgents/team.ts';
import { standInProvider } from '../server/ai/standIn.ts';
import type { AskRequest, AskResult } from '../server/llm.ts';

const stand = standInProvider(), main = withCode('architect');
const sub = (id: string): Agent => ({ ...withCode('architect'), id: `sub-${id}`, version: 1, contract: 1, limits: { seconds: 60 }, parts: { system: `You are the subagent for ${id}.` } });
const GIVEN = { brief: 'พนักงานวางรีวิวของลูกค้า ให้ AI ร่างคำตอบไม่เกิน 400 ตัวอักษร ห้ามพูดว่า "คืนเงินแน่นอน" หัวหน้าร้านอ่านก่อนใช้', said: [{ q: 'ใครอ่าน', a: 'หัวหน้าร้าน' }], have: ['นโยบาย'], departments: ['ร้าน'], notes: [{ name: 'นโยบาย', text: 'คืนเงินภายใน 7 วัน' }] };
const fill = (...ids: string[]): Filled => Object.fromEntries(ids.map((id) => [id, { agent: sub(id), name: `ตัว ${id}`, stopped: null }])) as Filled;
const FOUND = { findings: [{ step: 'whole', kind: 'missing', what: 'ยังไม่ได้บอกเวลา' }] };
/** the default plan with a second checker after the first, and rounds of mending */
const twoCheckers = (rounds = 1): TeamPlan => { const p = defaultTeam(); const at = p.positions.findIndex((x) => x.id === 'check'); p.positions.splice(at + 1, 0, { id: 'check-thai', kind: 'check', name: 'ตรวจภาษาไทย', does: 'อ่านคำไทย', agent: 'sub-check-thai', version: 1 }); p.route = p.route.flatMap((r) => (r.from === 'check' ? [{ from: 'check', to: 'check-thai', when: 'always' as const }, { from: 'check-thai', to: r.to, when: r.when }] : [r])); return { ...p, rounds }; };
async function work(filled: Filled, plan?: TeamPlan, answer: (r: AskRequest, n: number) => Record<string, unknown> | 'throw' | undefined = () => undefined, more: object = {}) {
  const sent: AskRequest[] = [];
  const draft = await runTeam(main, 'Architect', filled, 2, GIVEN, { ask: async (_, r) => { const q = { recordKey: '', ...r } as AskRequest; sent.push(q); const mine = answer(q, sent.length); if (mine === 'throw') throw new Error('no answer'); return { ...await stand.ask(q), ...(mine ? { answer: mine } : {}), tokensIn: 1, tokensOut: 1, sent: { system: q.system, prompt: q.prompt } } as AskResult; }, ...more }, plan);
  return { draft: draft as any, sent };
}
const check = (r: AskRequest) => (r.purpose === 'slot-check' ? FOUND : undefined);

test('the plan of today: no problem, the order of before, PLANNED calls, and the same questions as asking with no plan', async () => {
  const p = defaultTeam();
  assert.deepEqual(teamProblems(p), []);
  assert.deepEqual(orderOf(p).map((x) => x.id), ['ask', 'brain', 'layout', 'main', 'write', 'cases', 'check', 'mend']);
  assert.equal(mostCalls({ ...p, positions: p.positions.map((x) => (x.kind === 'main' || x.kind === 'mend' ? x : { ...x, agent: `sub-${x.id}`, version: 1 })) }), PLANNED);
  for (const ids of [[], ['ask', 'brain', 'layout', 'write', 'cases', 'check'], ['check']]) {
    const a = await work(fill(...ids), undefined, check), b = await work(fill(...ids), defaultTeam(), check);
    assert.equal(JSON.stringify(a.sent), JSON.stringify(b.sent), ids.join() || 'empty');
    assert.deepEqual(a.draft.parts.map((x: any) => [x.id, x.state]), b.draft.parts.map((x: any) => [x.id, x.state]));
  }
  // the seats of an older set stand in the positions of the same id
  assert.deepEqual(defaultTeam({ check: { agent: 'sub-check', version: 3 } }).positions.find((x) => x.id === 'check'), { id: 'check', kind: 'check', name: 'ตรวจร่าง', does: 'สิ่งที่ขาดหรือผิด บอกเป็นขั้น', agent: 'sub-check', version: 3 });
});

test('two checkers: both are asked at their place, each as kind check with its own position, their findings go together into one mend', async () => {
  const { draft, sent } = await work(fill('check', 'check-thai'), twoCheckers(), check);
  assert.deepEqual(sent.map((r) => [r.purpose, (r.agent as any)?.slot ?? null, (r.agent as any)?.position ?? null]), [['architect', 'main', null], ['slot-check', 'check', null], ['slot-check', 'check', 'check-thai'], ['architect', 'mend', null]]);
  assert.deepEqual(draft.parts.map((x: any) => [x.id, x.kind ?? x.id, x.state, x.name]), [['main', 'main', 'done', 'ร่างทั้งชิ้น'], ['check', 'check', 'done', 'ตรวจร่าง'], ['check-thai', 'check', 'done', 'ตรวจภาษาไทย'], ['mend', 'mend', 'done', 'แก้ตามที่ตรวจ']]);
  assert.equal(draft.findings.length, 2);
  assert.match(sent[3].prompt, /ยังไม่ได้บอกเวลา[\s\S]*ยังไม่ได้บอกเวลา/, 'the mend reads both');
  assert.equal(draft.result, 'draft');
});

test('two rounds: the checks read the mended draft again and send it back once more; nothing found ends the rounds', async () => {
  const two = await work(fill('check', 'check-thai'), twoCheckers(2), check);
  assert.deepEqual(two.sent.map((r) => (r.agent as any)?.position ?? (r.agent as any)?.slot ?? r.purpose), ['main', 'check', 'check-thai', 'mend', 'check', 'check-thai', 'mend']);
  let n = 0; const calm = await work(fill('check', 'check-thai'), twoCheckers(2), (r) => (r.purpose === 'slot-check' ? (++n <= 2 ? FOUND : { findings: [] }) : undefined));
  assert.equal(calm.sent.filter((r) => (r.agent as any)?.slot === 'mend').length, 1, 'found nothing in round 2: no second mend');
});

for (const [name, plan, filled] of [['the plan of today', () => defaultTeam(), () => fill('check')], ['two checkers', () => twoCheckers(), () => fill('check', 'check-thai')]] as const) {
  test(`${name}: a checker that breaks loses no draft; a wrong form is asked once more; a stop is said; time is kept for the Architect; the ceiling holds`, async () => {
    const broke = await work(filled(), plan(), (r) => (r.purpose === 'slot-check' ? 'throw' : undefined));
    assert.equal(broke.draft.result, 'draft'); assert.ok(broke.draft.parts.filter((x: any) => (x.kind ?? x.id) === 'check').every((x: any) => x.state === 'alone' && /ไม่ได้คำตอบ/.test(x.why)));
    const wrong = await work(filled(), plan(), (r) => (r.purpose === 'slot-check' ? { nothing: true } : undefined));
    assert.ok(wrong.draft.parts.filter((x: any) => (x.kind ?? x.id) === 'check').every((x: any) => x.calls === 2 && x.why === 'กรอกแบบฟอร์มผิดสองครั้ง'), 'asked twice, then the main agent does the part');
    let stop = false; const halted = await work(filled(), plan(), (r) => { if (r.purpose === 'architect') stop = true; return undefined; }, { stopped: () => stop });
    assert.equal(halted.draft.result, 'draft', 'the draft made before the stop is kept'); assert.ok(halted.draft.parts.some((x: any) => x.why === 'หยุดตามที่กด'));
    // time is kept for the Architect: a part before it gets only what is left after the Architect's own seconds
    let first = true; const late = await work({ ...filled(), ...fill('ask') }, plan(), undefined, { now: () => (first ? ((first = false), 0) : (10 * 60 - 150) * 1000) });
    assert.match(late.draft.parts.find((x: any) => x.id === 'ask').why, /เวลาของทีมไม่พอ/); assert.ok(late.sent.some((r) => r.purpose === 'architect'), 'the Architect is asked'); assert.equal(late.draft.result, 'draft');
    const many = await work(fill(...Array.from({ length: 14 }, (_, i) => `check-${i}`), 'check'), { ...plan(), positions: [...plan().positions, ...Array.from({ length: 14 }, (_, i) => ({ id: `check-${i}`, kind: 'check' as const, name: `ตรวจ ${i}`, does: '', agent: `sub-${i}`, version: 1 }))], route: [...plan().route, ...Array.from({ length: 14 }, (_, i) => ({ from: i ? `check-${i - 1}` : 'cases', to: `check-${i}`, when: 'always' as const }))] }, check);
    assert.ok(many.sent.length <= CEILING, `${many.sent.length} calls`);
  });
}

test('what a plan may not be is said beside its place, before it goes into use', () => {
  const p = defaultTeam(), say = (x: TeamPlan) => teamProblems(x).map((e) => e.words).join(' | ');
  assert.match(say({ ...p, positions: [...p.positions, { id: 'main-2', kind: 'main', name: 'อีกคน', does: '', agent: null, version: null }] }), /Architect ตำแหน่งเดียว/);
  assert.match(say({ ...p, positions: p.positions.map((x) => (x.kind === 'main' ? { ...x, off: true as const } : x)) }), /เอาออกหรือปิดไม่ได้/);
  assert.match(say({ ...p, route: [...p.route, { from: 'cases', to: 'write', when: 'always' }] }), /วนกลับ/);
  assert.match(say({ ...p, route: p.route.map((r) => (r.to === 'mend' ? { ...r, when: 'if the boss says so' as never } : r)) }), /ไม่รู้จัก/);
  assert.match(say({ ...p, route: [{ from: 'ask', to: 'write', when: 'always' }, ...p.route.filter((r) => r.to !== 'write' && r.from !== 'write'), { from: 'write', to: 'brain', when: 'always' }] }), /ต้องการ draft/);
  assert.match(say({ ...p, rounds: 3 }), /0 ถึง 2/);
  assert.match(say({ ...p, positions: [...p.positions, { id: 'cases-2', kind: 'cases', name: 'เคสอีกชุด', does: '', agent: 'x', version: 1 }], route: [...p.route, { from: 'cases', to: 'cases-2', when: 'always' }] }), /มีได้ตำแหน่งเดียว/);
  assert.match(say({ ...p, positions: [...p.positions, { id: 'lonely', kind: 'check', name: 'ตรวจเปล่า', does: '', agent: 'x', version: 1 }] }), /ไม่มีเส้นทางไปถึง "ตรวจเปล่า"/);
  assert.deepEqual(teamProblems(twoCheckers(2)), []);
  assert.equal(mostCalls(twoCheckers(2)), 1 + 1 + 2 + 1, 'one checker filled in the plan: itself, the Architect, two mends and its second look');
});
