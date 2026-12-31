// Platform Admin (web/platform-admin): the page is served, its words are whole, it asks only this app, what it works out from the server's answers is right, and a key never comes back. No AI is asked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { fakeLabShelf, SHELF_TOKEN } from './fakes/fakeLabShelf.ts';
import { startTestApp } from './helpers.ts';

const DIR = path.join(import.meta.dirname, '..', 'web', 'platform-admin'), files = fs.readdirSync(DIR, { recursive: true }).map(String).filter((f) => f.endsWith('.js'));
const words = await import(path.join(DIR, 'words.js')), model = await import(path.join(DIR, 'model.js'));
let app: Awaited<ReturnType<typeof startTestApp>>, lab: Awaited<ReturnType<typeof fakeLabShelf>>, owner: Awaited<ReturnType<typeof app.login>>;
before(async () => { app = await startTestApp({ latest: true, madeMode: 'stand-in' }); lab = await fakeLabShelf(); owner = await app.login('owner'); });
after(async () => { await lab.stop(); await app.stop(); });

test('it is served at /platform-admin/, with the policy that lets nothing in from outside', async () => {
  for (const at of ['/platform-admin/', '/platform-admin']) { const r = await fetch(app.url + at); assert.equal(r.status, 200); assert.match(await r.text(), /Platform Admin/); assert.match(r.headers.get('content-security-policy') ?? '', /default-src 'self'/); }
});
test('every word that is asked for exists, and no file names an address outside this machine or another folder', () => {
  for (const f of files.filter((x) => x !== 'words.js')) {
    const text = fs.readFileSync(path.join(DIR, f), 'utf8');
    for (const [, key] of text.matchAll(/\bw\('([^']+)'/g)) assert.ok(words.has(key), `${f}: ${key}`);
    for (const [url] of text.matchAll(/https?:\/\/[^\s'"`)]+/g)) assert.match(url, /^http:\/\/(?:127\.0\.0\.1|www\.w3\.org\/2000\/svg)/, `${f}: ${url}`);
    for (const [, from] of text.matchAll(/from '([^']+)'/g)) assert.ok(path.join(DIR, path.dirname(f), from).startsWith(DIR), `${f}: ${from}`);
    assert.doesNotMatch(text, /\.innerHTML|sendBeacon|WebSocket/, f);
  }
});
test('the key is saved and never handed back, and connecting changes nothing in use', async () => {
  const before2 = await owner.get('/api/owner/agents');
  const r = await owner.put('/api/owner/lab-link', { base: lab.base, token: SHELF_TOKEN });
  assert.equal(r.status, 200); assert.equal(r.data.link.state, 'connected'); assert.equal(r.data.link.hasToken, true);
  for (const at of ['/api/owner/lab-link', '/api/owner/agents', '/api/owner/db/app_agent_versions']) assert.ok(!JSON.stringify((await owner.get(at)).data).includes(SHELF_TOKEN), at);
  assert.deepEqual((await owner.get('/api/owner/agents')).data.set, before2.data.set);
});
test('the rows of the registry: every thing once by its own key, states never mixed, no score is not measured', async () => {
  const link = (await owner.get('/api/owner/lab-link')).data, map = (await owner.get('/api/owner/agents')).data, rows = model.registryRows(link, map.team.positions);
  assert.equal(new Set(rows.map(model.keyOf)).size, rows.length);
  for (const r of rows) assert.ok(model.STATES.includes(r.state), r.state);
  assert.equal(model.STATES.reduce((n: number, s: string) => n + rows.filter((r: { state: string }) => r.state === s).length, 0), rows.length);
  assert.ok(rows.some((r: { state: string }) => r.state === 'inuse')); assert.equal(model.evidence(null).kind, 'none'); assert.equal(model.evidence({ passed: 0, of: 0 }).kind, 'none'); assert.equal(model.evidence({ passed: 3, of: 4, real: true }, true).kind, 'madeup');
});
test('a refusal of the server is told under the check it is about', () => {
  const at = (th: string) => model.failedCheck(th);
  assert.equal(at('judge รุ่น 2 ยังไม่ได้รับอนุมัติใน Lab'), 'approved'); assert.equal(at('Lab ถอน old-checker รุ่น 1 แล้ว'), 'approved'); assert.equal(at('ไฟล์ของ brain-ask รุ่น 2 ที่ได้มาไม่ตรงกับที่ Lab บอกไว้'), 'hash');
  assert.equal(at('import judge รุ่น 3 ไม่ได้: ทำมาสำหรับข้อตกลงรุ่น 99 ไม่ตรงกับที่แอปนี้อ่านได้'), 'contract'); assert.equal(at('something else'), null);
});
test('the audit says from which set to which, both ways', () => {
  const uses = [{ id: 2, version: 3, back: 0, moved: '[]', by_user: 1, at: '2026-01-02T00:00:00Z' }, { id: 3, version: 2, back: 1, moved: '[{"agent":"architect","was":{"version":2},"now":{"ver', by_user: 1, at: '2026-01-03T00:00:00Z' }, { id: 1, version: 2, back: 0, moved: '[{"agent":"architect","was":{"version":1},"now":{"version":2}}]', by_user: 1, at: '2026-01-01T00:00:00Z' }];
  const rows = model.auditRows({ uses, versions: [], subs: [], stops: [], link: { link: { refusals: [], lab: null, base: '' } }, people: new Map([[1, 'Somebody']]) });
  assert.deepEqual(rows.map((r: { kind: string; from: number; to: number }) => [r.kind, r.from, r.to]), [['back', 3, 2], ['activated', 2, 3], ['activated', 1, 2]]);
  assert.equal(rows[0].moved.cut, true); assert.equal(rows[2].moved.rows[0].now, 'v2'); assert.equal(rows[0].who, 'Somebody');
});
test('an old list is stale, and two texts differ line by line', () => {
  const now = Date.now(); assert.equal(model.linkState({ state: 'connected', okAt: new Date(now - 25 * 3600e3).toISOString() }, now), 'stale'); assert.equal(model.linkState({ state: 'connected', okAt: new Date(now).toISOString() }, now), 'connected');
  assert.deepEqual(model.diffLines('a\nb', 'a\nc'), [[' ', 'a'], ['-', 'b'], ['+', 'c']]);
});
test('while a draft waits, a browser that never saw the team in use does not call a working helper unused', () => {
  const fits = [{ agent: 'safety-checker', name: 'Made-up safety-checker' }], who = { agent: 'safety-checker', name: 'Made-up safety-checker', version: 1 }, map = (p: object[], words: string[]) => ({ set: { version: 2, at: 'x' }, team: { positions: p }, draft: { changes: words.map((w) => ({ team: true, words: w })) } });
  const stood = (m: object) => model.teamInUse(m, null).positions.filter((p: { who: unknown }) => p.who).map((p: { who: { agent: string; version: number } }) => `${p.who.agent} ${p.who.version}`);
  assert.deepEqual(stood(map([{ id: 'check-2', kind: 'check', changed: false, who, fits }], [])), ['safety-checker 1']);
  assert.deepEqual(stood(map([{ id: 'check-2', kind: 'check', changed: true, who: null, fits }], ['"ตรวจ": Made-up safety-checker รุ่น 1 → Architect ทำเอง'])), ['safety-checker 1']);
  assert.equal(model.teamInUse(map([], ['เอา "ตรวจ" ออก']), null).unsure, true);
});
test('last use comes from the calls when there is no run, by day only when it is certain, and what is not known is said so', () => {
  const page = (days: object[], versions: [number, number][]) => ({ days, versions: versions.map(([version, calls]) => ({ version, sums: { calls } })) }), runs = (calls: [string, object][], list: object[] = []) => ({ runs: list, calls: new Map(calls) });
  const quiet = { day: '2026-12-26', calls: 0 }, busy = { day: '2026-12-27', calls: 3 }, r = { agent: 'judge', version: 1 };
  assert.deepEqual(model.usedAt(runs([['judge', page([quiet, busy], [[1, 3]])]]), r), { day: '2026-12-27' });
  assert.deepEqual(model.usedAt(runs([['judge', page([quiet, busy], [[1, 2], [2, 1]])]]), r), { within: 2 }); assert.deepEqual(model.usedAt(runs([['judge', page([quiet], [[1, 0]])]]), r), { none: 1 }); assert.deepEqual(model.usedAt(runs([]), r), {});
  assert.deepEqual(model.usedAt(runs([['judge', page([quiet, busy], [[1, 3]])]], [{ id: 'R-1', agent: 'judge', version: 1, at: '2026-12-28T05:00:00Z' }]), r), { at: '2026-12-28T05:00:00Z', id: 'R-1' });
  assert.deepEqual(model.usedAt(runs([['judge', page([quiet, busy], [[1, 3]])]], [{ id: 'R-1', agent: 'judge', version: 1, at: '2026-12-20T05:00:00Z' }]), r), { day: '2026-12-27' });
});
test('a skipped helper is no error, and an agent without runs says why', () => {
  const f = model.faults([{ state: 'skipped', error: 'left out' }, { state: 'failed', error: 'broke' }, { state: 'done', error: null }, { state: 'done', error: 'no cases' }, { state: 'skipped', error: null, output: 'nobody there' }, { state: 'failed', error: null, hidden: 'company' }, { state: 'done', error: null, hidden: 'company' }]);
  assert.deepEqual(f, { errors: ['broke'], open: ['no cases'], skipped: ['left out', 'nobody there'], hidden: 1 });
  assert.deepEqual(['architect', 'judge', 'tool-evaluator', 'safety-checker'].map(model.traceless), [null, 'counts', 'inBuilder', 'inTeam']); for (const k of ['counts', 'inBuilder', 'inTeam']) assert.ok(words.has(`use.${k}`));
});
test('the set of a run: its number, an owner\'s try of something else, or not recorded, and the three are never mixed', () => {
  const since = '2026-12-29T00:00:00Z', at = '2026-12-29T01:00:00Z', old = '2026-12-28T00:00:00Z', of = (r: object) => model.setOfRun({ set: null, team: null, where: 'studio', at, ...r }, since);
  assert.deepEqual([of({ set: 5 }), of({ team: 3, at: old }), of({ where: 'playground' }), of({ where: 'playground', at: old }), of({ at: old }), model.setOfRun({ set: null, where: 'playground', at }, null)], [{ n: 5 }, { n: 3 }, { other: true }, {}, {}, {}]);
});
test('every link of these pages leads to a page that is there', () => {
  const menu = /const PAGES = \{([^}]+)\}/.exec(fs.readFileSync(path.join(DIR, 'app.js'), 'utf8'))![1].split(',').map((x) => x.split(':')[0].trim()), links = files.flatMap((f) => [...fs.readFileSync(path.join(DIR, f), 'utf8').matchAll(/['"`]#\/([a-z]+)/g)].map((m) => m[1]));
  assert.equal(menu.length, 7); assert.ok(links.length > 20); assert.deepEqual([...new Set(links)].filter((l) => !menu.includes(l)), []);
});
test('one word for one thing: the words replaced in the last polish stand nowhere', () => {
  const said = fs.readFileSync(path.join(DIR, 'words.js'), 'utf8').split('\n').filter((l) => !/^\s*(?:\/\/|\/\*)/.test(l)).flatMap((l) => [...l.matchAll(/'((?:[^'\\]|\\.)*)'/g)].map((m) => m[1]));
  assert.ok(said.length > 500); assert.deepEqual(said.filter((x) => /set in use|went back|go back|going back|restore set|earlier sets|\bmend|does not fit|^print$|answered by|\bpress\b/i.test(x)), []);
});
test('a step of a company is called by what is known of it, equal ones fold, and each state keeps its own word', () => {
  const st = (seq: number, kind: string, more = {}) => ({ seq, kind, name: kind, parent: null, state: 'done', hidden: 'company', ms: 1, ...more }), steps = [st(1, 'agent', { agent: 'architect', version: 1 }), st(2, 'check'), st(3, 'check', { name: 'refused', state: 'refused' }), st(4, 'decision', { name: 'Apply' }), st(5, 'tool'), st(6, 'tool'), st(7, 'tool'), st(8, 'check', { state: 'skipped' }), st(9, 'check', { hidden: null, name: 'talk' })];
  assert.deepEqual([...model.stepLabels(steps).values()], ['Architect v1', 'Check 1', 'Refused change', 'Decision: Apply', 'Tool call 1 of 3', 'Tool call 2 of 3', 'Tool call 3 of 3', 'Check 2', 'Talk']);
  assert.deepEqual(model.foldSteps(steps, steps).map((g: { steps: { seq: number }[] }) => g.steps.length), [1, 1, 1, 1, 3, 1, 1]); assert.equal(model.stepCounts(steps), '1 refused · 1 skipped');
  assert.equal(model.foldSteps([st(1, 'tool'), st(2, 'tool', { state: 'failed' }), st(3, 'tool')], []).length, 3, 'a failed step is never folded away');
});
test('the three groups come from the server, each role in one of them, and a list of one group holds no other', async () => {
  const link = (await owner.get('/api/owner/lab-link')).data, map = (await owner.get('/api/owner/agents')).data, rows = model.registryRows(link, map.team.positions), of = (g: string) => [...new Set(model.filterRows(rows, { group: g }).map((r: { role: string }) => r.role))].sort();
  assert.deepEqual(link.roles.filter((r: { group: string }) => r.group === 'beta').map((r: { role: string }) => r.role).sort(), ['tool-builder', 'tool-evaluator']); assert.deepEqual(of('beta'), ['tool-builder', 'tool-evaluator']);
  assert.ok(link.roles.every((r: { role: string; group: string }) => (r.role === 'architect' || r.role.startsWith('slot:')) === (r.group === 'build'))); assert.ok(of('shared').includes('english')); assert.ok(!of('shared').includes('architect')); assert.equal(link.ai, 'recorded');
});
test('what the pages say of AI is the mode of the server, and no address or name of a preview stands in them', () => {
  const pages = files.map((f) => [f, fs.readFileSync(path.join(DIR, f), 'utf8')]); assert.deepEqual(pages.filter(([, t]) => /Test app|class: 'truth'/.test(t)).map(([f]) => f), [], 'no badge');
  assert.match(pages.find(([f]) => f === 'pages/settings.js')![1], /start-mode/, 'the start mode is a line of Settings');
  for (const [f, text] of pages) assert.doesNotMatch(text, /\/index\.html|older app/, `${f} leads to no page of the app before this one`);
  for (const f of files) assert.doesNotMatch(fs.readFileSync(path.join(DIR, f), 'utf8'), /:9137|:9029|Holds simulated data/, f);
});
test('a refused activation tells a result of the Lab apart from no result at all', () => {
  const lab = 'Architect รุ่น 2 สอบใน Lab ด้วย AI จริง 5/5 (ทีมรุ่น 3) · 1/1 (agent รุ่น 2) แต่ยังไม่มีผลสอบในแอปนี้', end = ' ติ๊กว่ารู้แล้วก่อนใช้ทั้งแอป';
  assert.equal(words.say(lab + end), 'Architect v2: with real AI in the Lab 5 of 5 (team v3), 1 of 1 (agent v2), but no result in this app yet. Say that you know it first.');
  assert.equal(words.say(`ตัวตรวจ รุ่น 1, ตัวถาม รุ่น 2 ยังไม่มีผลสอบกับ AI จริง · ${lab.replace(' แต่', ' ตามข้อมูลเก่า แต่')}${end}`), 'ตัวตรวจ v1, ตัวถาม v2: no result with real AI. Architect v2: with real AI in the Lab 5 of 5 (team v3), 1 of 1 (agent v2), from an old list, but no result in this app yet. Say that you know it first.');
  assert.equal(words.say(`Architect รุ่น 2 ยังไม่มีผลสอบกับ AI จริง${end}`), 'Architect v2: no result with real AI. Say that you know it first.');
});
test('the audit tells every event once, with who, and older rows still show', () => {
  const ev = (id: number, what: string, more = {}) => ({ id, at: `2026-01-0${id}T00:00:00Z`, by: 'Somebody', what, ok: true, base: 'http://127.0.0.1:1', lab: 'Lab One', agent: null, version: null, sha256: null, set: null, why: '', ...more }), at = (n: number) => `2026-01-0${n}T00:00:01Z`;
  const rows = model.auditRows({ uses: [{ id: 1, version: 2, back: 0, moved: '[]', by_user: 9, at: at(4) }], versions: [{ made: 'lab', agent: 'architect', version: 2, taken_at: at(3), taken_by: 9 }, { made: 'lab', agent: 'judge', version: 2, taken_at: '2025-12-01T00:00:00Z', taken_by: 9 }], subs: [], stops: [], people: new Map(),
    link: { link: { lab: null, refusals: [{ at: at(2), agent: 'x', version: 1, why: 'no' }], events: [ev(5, 'back', { ok: false, set: 7, why: 'not now' }), ev(4, 'activate', { set: 2 }), ev(3, 'import', { agent: 'architect', version: 2, sha256: 'ab' }), ev(2, 'import', { ok: false, agent: 'x', version: 1, why: 'no' }), ev(1, 'connect')] } } });
  assert.deepEqual(rows.map((r: { kind: string; who: string | null }) => [r.kind, r.who]), [['refused', 'Somebody'], ['activated', 'Somebody'], ['imported', 'Somebody'], ['refused', 'Somebody'], ['connect', 'Somebody'], ['imported', null]]);
  assert.match(rows[0].why, /^Rollback to set 7: /);
});
test('the very same bytes, here and in the Lab, have the result of the Lab when the package carries none', () => {
  const link = (here: string) => ({ link: { lab: { name: 'Lab One' }, catalog: { versions: [] } }, unknown: [], roles: [{ role: 'architect', name: 'Architect', group: 'build', installed: [{ agent: 'architect', version: 2, from: 'lab', evidence: null, link: { lab: { name: 'Lab One' }, approval: null } }], lab: [{ id: 'architect', version: 2, status: 'approved', here, proof: { real: true, passed: 1, of: 1 }, approval: null }] }] });
  assert.equal(model.registryRows(link('same'), [])[0].evidence.kind, 'real'); assert.equal(model.registryRows(link('other'), [])[0].evidence.kind, 'none');
});
test('answers now and the last sync are two facts: without a reading nobody knows, and an old sync never makes it connected', () => {
  const now = Date.now(), t = (h: number) => new Date(now - h * 3600e3).toISOString(), l = { state: 'connected', hasToken: true, okAt: t(0), triedAt: t(0) }, is = (lab: object | null, x: object = {}) => model.linkNow({ ...l, ...x }, lab), sync = (x: object) => model.syncOf({ ...l, ...x }, now);
  assert.equal(is(null), 'unchecked'); assert.equal(is({ state: 'unknown', why: 'unread' }), 'unchecked'); assert.equal(model.linkTone('unchecked'), '');
  assert.equal(is({ state: 'healthy', why: 'ok' }), 'connected'); assert.equal(is({ state: 'offline', why: 'unreachable' }), 'unreachable'); assert.equal(is({ state: 'degraded', why: 'unauthorized' }), 'unauthorized');
  assert.equal(is({ state: 'healthy', why: 'ok' }, { state: 'unreachable' }), 'connected', 'it was closed at the last sync, and it answers now'); assert.equal(is({ state: 'offline', why: 'not_connected' }, { state: 'not_connected', hasToken: false }), 'not_connected');
  assert.equal(is({ state: 'degraded', why: 'old_sync' }, { okAt: t(25) }), 'stale');
  assert.deepEqual([sync({}), sync({ okAt: t(25) }), sync({ okAt: null }), sync({ okAt: t(2), state: 'unreachable' })], ['fresh', 'old', 'never', 'failed']);
  const strip = (lab: object | null) => model.context({ map: { set: { version: 2 }, team: { positions: [], problems: [] }, draft: null }, link: { test: false, link: { ...l, lab: { name: 'Lab One' } } } }, () => 'then', now, lab).map((x: string[]) => x[1]);
  assert.ok(strip(null).some((x: string) => x === `Lab One: ${words.w('link.unchecked')}`)); assert.ok(strip(null).some((x: string) => /^Last successful sync/.test(x)));
});
// the app and the Lab each have a v1 of the Architect; v2 is the Lab's and works
const A = '1'.repeat(64), B = '2'.repeat(64), twins = () => model.registryRows({ link: { lab: { name: 'Lab One' }, catalog: { versions: [] } }, unknown: [], roles: [{ role: 'architect', name: 'Architect', group: 'build', installed: [{ agent: 'architect', version: 1, from: 'code', evidence: null, packageSha: null }, { agent: 'architect', version: 2, from: 'lab', inUse: true, evidence: null, packageSha: B, link: { lab: { name: 'Lab One' }, approval: null } }],
  lab: [{ id: 'architect', version: 1, status: 'approved', here: 'app', packageSha: A, proof: null, approval: null }, { id: 'architect', version: 2, status: 'approved', here: 'same', packageSha: B, proof: { real: true, passed: 1, of: 1 }, approval: null }] }] }, []);
test('the same number from the app and from the Lab is two things: key, name and address each say which, and an old address asks', () => {
  const rows = twins(), [app1, lab2, lab1] = rows; assert.equal(rows.length, 3); assert.equal(new Set(rows.map(model.keyOf)).size, 3); assert.equal(new Set(rows.map((r: object) => model.url.agent(r, 1))).size, 3);
  assert.deepEqual(rows.map(model.refOf), ['1.app', `2.lab.${B.slice(0, 12)}`, `1.lab.${A.slice(0, 12)}`]); assert.deepEqual(rows.map((r: object) => model.verName(rows, r)), ['v1 (With the app)', 'v2', 'v1 (Agent Lab)']);
  for (const r of rows) assert.deepEqual(model.rowsAt(rows, model.refOf(r)), [r]);
  assert.deepEqual(model.rowsAt(rows, '1'), [app1, lab1], 'the number fits both, so the page asks'); assert.deepEqual(model.rowsAt(rows, '2'), [lab2], 'the number fits one, so it opens');
  assert.deepEqual(model.rowsAt(rows, `1.lab.${B.slice(0, 12)}`), [], 'another package is not opened in its place'); assert.deepEqual(model.rowsAt(rows, 'x'), []);
  assert.equal(lab1.state, 'unfit', 'approved, but its number is taken here'); assert.match(model.url.review('agent', 'architect', 1, A), new RegExp(`pkg=${A.slice(0, 12)}$`));
});
test('what the Lab proved and what ran here are never one number, and no run of v1 is read as one of v2', () => {
  const rows = twins(), [app1, lab2, lab1] = rows, run = (id: string, version: number, at: string) => ({ id, agent: 'architect', version, at, where: 'playground', evidence: 'real' });
  const runs = { runs: [run('R-2', 1, '2026-12-28T02:00:00Z'), run('R-1', 1, '2026-12-28T01:00:00Z')], calls: new Map() };
  assert.equal(model.ranHere(null, lab2), null, 'not read yet is not "no run"');
  const two = model.ranHere(runs, lab2); assert.deepEqual([two.ran, two.n, two.real], [false, 0, 0]); assert.deepEqual(two.others, [{ version: 1, n: 2, at: '2026-12-28T02:00:00Z' }]); assert.equal(lab2.evidence.kind, 'real');
  assert.deepEqual([model.ranHere(runs, app1).n, app1.evidence.kind], [2, 'none'], 'local runs give no Lab evidence'); assert.deepEqual([model.ranHere(runs, lab1).absent, model.ranHere(runs, lab1).n], [true, 0]); assert.equal(model.lastUse(runs, lab1), null); assert.deepEqual(model.usedAt(runs, lab1), {});
  assert.deepEqual(model.notRunYet(rows, runs), [lab2]); assert.equal(model.worksNow(rows, runs.runs[0]), false);
  assert.deepEqual(model.notRunYet(rows, { ...runs, runs: [run('R-3', 2, '2026-12-28T03:00:00Z'), ...runs.runs] }), []); assert.equal(model.worksNow(rows, run('R-3', 2, 'x')), true);
});
test('a real result of the Lab answers what the bare package leaves open, and nothing more', () => {
  const said = ['ไม่มีผลของข้อที่กันไว้', 'ไม่ได้บอกว่าสอบกับโมเดลไหน', 'ไม่ได้สอบกับ AI จริง'];
  assert.deepEqual(model.leftOpen(said, { kind: 'real', model: 'm' }), said.slice(0, 1)); assert.deepEqual(model.leftOpen(said, { kind: 'none' }), said); assert.deepEqual(model.leftOpen(said, { kind: 'simulated', model: 'm' }), [said[0], said[2]]);
});
test('connected shows Sync, Change and Disconnect only; a test stands in the form and must pass before Connect opens', () => {
  const text = fs.readFileSync(path.join(DIR, 'pages', 'lab.js'), 'utf8'); assert.doesNotMatch(text, /id: 'test'/); assert.match(text, /id: 'l-save', disabled: true/); assert.match(text, /id: 'l-test',[^\n]*hidden: true/); assert.match(text, /!whole\(\) \|\| !fits\(\)/);
});
test('what changed in a version that comes with the app is said in English', () => {
  const root = path.join(DIR, '..', '..', 'agents'), notes = (fs.readdirSync(root, { recursive: true }) as string[]).filter((f) => path.basename(f) === 'agent.json').map((f) => [f, JSON.parse(fs.readFileSync(path.join(root, f), 'utf8')).changed]).filter(([, x]) => x);
  assert.ok(notes.length >= 9); for (const [f, x] of notes) assert.doesNotMatch(words.say(x), /[\u0e00-\u0e7f]/, f);
});
