// The map as an editor of the build team (lab-link SCOPE-MAP.md): add a position of a kind, name it, give it an agent and version, move it, set when it works, see the most calls and every problem in words beside
// its place, put it in use by one press, take it out, bring it back, go back. Older sets read as before. No AI is asked.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { planOf, setInUse, tidy } from '../server/appAgents/sets.ts';
import { defaultTeam } from '../server/appAgents/slots.ts';
import { laySubs } from './fakes/subagents.ts';
import { startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, owner: Client;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); owner = await app.login('owner'); laySubs(app.context.db, (app.context.db.prepare("SELECT id FROM users WHERE username = 'owner'").get() as { id: number }).id); });
after(async () => { await app.stop(); });
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 600)); return r.data; };
const no = (r: { status: number; data: any }, words: RegExp) => { assert.ok(r.status >= 400, `not refused: ${JSON.stringify(r.data).slice(0, 300)}`); assert.match(r.data.error, words); };
const team = (body: object) => owner.put('/api/owner/agents-team', body);
const use = async () => { const { draft } = ok(await owner.get('/api/owner/agents')); return owner.post('/api/owner/agents-draft/use', { seen: draft?.print, sure: true }); };
const ids = (page: any) => page.team.positions.filter((p: any) => !p.off).map((p: any) => p.id);

test('a set of before has the team of today, and is written as before', () => {
  assert.deepEqual(planOf({ agents: {} }), defaultTeam()); assert.deepEqual(planOf({ agents: {}, slots: { check: { agent: 'reviewer', version: 1 } } }).positions.find((p) => p.id === 'check')!.agent, 'reviewer');
  assert.deepEqual(tidy({ agents: {}, slots: { ask: { agent: 'lead', version: 1 } }, team: defaultTeam({ ask: { agent: 'lead', version: 1 } }) }), { slots: { ask: { agent: 'lead', version: 1 } }, agents: {} }, 'a plan that is the team of today is no plan of its own');
});

test('a second checker: add, name, fill, move, when, the most calls and problems beside it, one press, out, back, and going back', async () => {
  let page = ok(await owner.get('/api/owner/agents')); assert.deepEqual(ids(page), ['ask', 'brain', 'layout', 'main', 'write', 'cases', 'check', 'mend']); assert.equal(page.team.most, 1);
  no(await team({ op: 'add', kind: 'main' }), /เพิ่มไม่ได้/); no(await team({ op: 'add', kind: 'ask' }), /มีได้ตำแหน่งเดียว/);
  page = ok(await team({ op: 'add', kind: 'check', name: 'ตรวจภาษาไทย' })); assert.deepEqual(ids(page), ['ask', 'brain', 'layout', 'main', 'write', 'cases', 'check', 'check-2', 'mend'], 'a check comes after the checks, before the mend');
  page = ok(await team({ op: 'name', id: 'check-2', name: 'ตรวจความปลอดภัย', does: 'หาสิ่งที่เสี่ยง' })); assert.equal(page.team.positions.find((p: any) => p.id === 'check-2').name, 'ตรวจความปลอดภัย');
  no(await team({ op: 'fill', id: 'check-2', agent: 'lead', version: 1 }), /ทำช่อง/);
  page = ok(await team({ op: 'fill', id: 'check-2', agent: 'reviewer', version: 1 })); assert.equal(page.team.positions.find((p: any) => p.id === 'check-2').who.name, 'Reviewer'); assert.equal(page.team.most, 3, 'one checker, the Architect, and one mend');
  page = ok(await team({ op: 'move', id: 'check-2', to: 0 })); const bad = page.team.positions.find((p: any) => p.id === 'check-2'); assert.ok(bad.problems.some((w: string) => /ก่อน Architect|หลัง Architect|ย้าย/.test(w)), JSON.stringify(bad.problems));
  no(await use(), /ทีมสร้าง workflow ยังมีเรื่องต้องแก้/);
  page = ok(await team({ op: 'move', id: 'check-2', to: 7 })); assert.deepEqual(page.team.positions.find((p: any) => p.id === 'check-2').problems, []);
  page = ok(await team({ op: 'when', id: 'check-2', when: 'has-notes' })); assert.equal(page.team.positions.find((p: any) => p.id === 'check-2').when, 'has-notes'); no(await team({ op: 'when', id: 'check-2', when: 'whenever I like' }), /รายการ/);
  page = ok(await team({ op: 'rounds', rounds: 2 })); assert.equal(page.team.most, 5); no(await team({ op: 'rounds', rounds: 3 }), /0 ถึง 2/);
  assert.ok(page.draft.changes.some((c: any) => /เพิ่มตำแหน่ง "ตรวจความปลอดภัย"/.test(c.words)), JSON.stringify(page.draft.changes));
  ok(await use()); const inUse = setInUse(app.context.db); assert.equal(planOf(inUse.set).positions.find((p) => p.id === 'check-2')!.agent, 'reviewer'); assert.equal(planOf(inUse.set).rounds, 2);
  page = ok(await team({ op: 'out', id: 'check-2' })); assert.ok(!ids(page).includes('check-2')); assert.deepEqual(page.team.out.map((p: any) => p.id), ['check-2']);
  page = ok(await team({ op: 'back', id: 'check-2' })); assert.ok(ids(page).includes('check-2'));
  page = ok(await team({ op: 'off', id: 'check-2', off: true })); assert.ok(!ids(page).includes('check-2')); assert.equal(page.team.positions.find((p: any) => p.id === 'check-2').off, true);
  no(await team({ op: 'off', id: 'main', off: true }), /Architect/); no(await team({ op: 'out', id: 'main' }), /Architect/);
  ok(await owner.post('/api/owner/agents-draft/drop', {}));
  ok(await owner.post('/api/owner/agents-sets/1/use', {})); assert.deepEqual(planOf(setInUse(app.context.db).set), defaultTeam(), 'going back brings the team of before, whole');
});
