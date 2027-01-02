// The walls of the latest app for everything that writes, and for the addresses only it has. tests/sweep.test.ts reads every GET of the app on
// 8982 between two companies; it asks no POST or PUT, no address of the latest app, nothing between two projects of one company, no closed
// account and no paused project. Here an outsider tries every one of those by name, and what belongs to the others must stay as it was.
// A write this file does not know makes it fail until it is said what an outsider would send there (BODY).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { BUILDER_LATEST, can, type Role } from '../server/permissions.ts';
import { OWNER_ROUTES, ROUTES } from '../server/routes.ts';
import { sendTry, isThaiSentence, oldKey, settle, startTestApp, useLive, type Client } from './helpers.ts';

type Answer = { status: number; data: any };
const TEMPLATE = path.join(ROOT, 'samples', 'customer-reply');
// three projects that can run work: two of one company with nobody in common, and one of another company
const PLACES = [
  { id: 'first-reply', company: 'home', builder: 'builder', staff: 'staff', admin: 'admin' },
  { id: 'second-reply', company: 'home', builder: 'builder2', staff: null, admin: 'admin' },
  { id: 'clinic-reply', company: 'clinic', builder: 'clinic-builder', staff: 'clinic-staff', admin: 'clinic-admin' },
] as const;
type Place = (typeof PLACES)[number];
type Things = { job: string; waiting: string; trial: string; review: string; key: string; secret: string; question: string; person: string; batch: string; system: string };

let app: Awaited<ReturnType<typeof startTestApp>>;
const as: Record<string, Client> = {}, things: Record<string, Things> = {};
const ok = <T extends Answer>(r: T): T => { assert.equal(r.status, 200, JSON.stringify(r.data)); return r; };
const idOf = (username: string) => String((app.context.db.prepare('SELECT id FROM users WHERE username = ?').get(username) as { id: number }).id);

before(async () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-walls-'));
  for (const p of PLACES) {
    const dir = path.join(projectsDir, p.id);
    fs.cpSync(TEMPLATE, dir, { recursive: true });
    const file = path.join(dir, 'project.json');
    fs.writeFileSync(file, JSON.stringify({ ...JSON.parse(fs.readFileSync(file, 'utf8')), id: p.id, name: `ตอบลูกค้า ${p.id}`, company: p.company, owner: p.builder, members: { [p.builder]: 'builder', ...(p.staff ? { [p.staff]: 'user' } : {}) } }));
    fs.writeFileSync(path.join(dir, 'video.json'), '{"title":"สมมติ"}');
    fs.mkdirSync(path.join(dir, 'media'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'media', 'picture.png'), 'not a real picture');
  }
  app = await startTestApp({ projectsDir, privateProjectsDir: fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-walls-new-')), latest: true, codexBin: '/usr/bin/false', claudeBin: '/usr/bin/false' });
  for (const who of ['staff', 'builder', 'builder2', 'admin', 'clinic-staff', 'clinic-builder', 'clinic-admin', 'owner'] as const) as[who] = await app.login(who);
  for (const p of PLACES) things[p.id] = await work(p);
  await settle(app);
});
after(async () => { await app.stop(); });

/** something of every kind in each project, made through the app */
async function work(p: Place): Promise<Things> {
  const builder = as[p.builder].in(p.id), sender = as[p.staff ?? p.builder].in(p.id), admin = as[p.admin].in(p.id);
  const send = async (message: string) => { const { id } = ok(await sender.post('/api/jobs', { message })).data; await settle(app); return id as string; };
  const job = await send('แจกันแตกมาในกล่อง');
  const draft = ok(await sender.get(`/api/jobs/${job}/draft`)).data;
  ok(await sender.post(`/api/jobs/${job}/decision`, { decision: 'approve', draftHash: draft.draftHash }));
  const waiting = await send('ของยังไม่ถึงเลย ช้ามาก');
  const trial = sendTry(app, 'builder', p.id, 'v2', 'ลองร่างหนึ่งงาน').data.id;
  await settle(app);
  useLive(app, 'v1', p.id);
  const run = ok(await builder.post('/api/evals', { version: 'v2' })).data.id;
  app.context.db.prepare('UPDATE eval_runs SET passed = 1 WHERE id = ?').run(run);
  const review = String(ok(await builder.post('/api/reviews', { version: 'v2', note: 'ช่วยดูให้หน่อย' })).data.id);
  const made = oldKey(app, Number(idOf(p.builder)), 'เทส');
  // many rows at once, and a system of the company that only this project may read (M4)
  await settle(app);
  const system = ok(await admin.post('/api/admin/systems', { kind: 'file-table', name: `Price ${p.id}`, about: 'x', project: p.id, key: 'รหัส', table: 'รหัส,ราคา\nA1,10' })).data.code as string, named = `system-of-${p.id}`; app.context.db.prepare('UPDATE connectors SET code = ? WHERE code = ? AND project = ?').run(named, system, p.id); // every company counts from one: the same name would be one's own
  return { system: named, job, waiting, trial, review, key: made.id, secret: made.key, person: idOf(p.builder) };
}

// ---------- what an outsider sends: the body that would work for someone inside ----------
const BODY: Record<string, (t: Things, victim: Place) => Record<string, unknown>> = {
  '/api/app-agents/steps/:id': () => ({ version: 1 }),
  '/api/ai/runtime/check': () => ({ position: 'architect' }), '/api/ai/operator': () => ({ code: 'AAAA-AAAA' }), // both about the one who asks (aiConnection.test.ts)
  '/api/jobs': () => ({ message: 'งานจากคนนอก' }), '/api/jobs/:id/decision': () => ({ decision: 'return', reason: 'จากคนนอก', draftHash: 'x' }), '/api/jobs/:id/answers': () => ({ answers: [{ id: 1, answer: 'x' }] }), '/api/jobs/:id/sent': () => ({}), '/api/jobs/:id/retry': () => ({}), '/api/jobs/:id/stop': () => ({}), '/api/jobs/:id/go-on': () => ({}), '/api/jobs/:id/again': () => ({ part: 'one', reason: 'จากคนนอก', draftHash: 'x' }), '/api/jobs/:id/list': () => ({ rows: [] }), '/api/jobs/:id/rows': () => ({}),
  '/api/jobs/:id/drawn': () => ({ part: 'one', upload: 'x', reason: 'จากคนนอก', draftHash: 'x' }),
  '/api/admin/systems': (_, v) => ({ kind: 'file-table', name: 'จากคนนอก', project: v.id, key: 'a', table: 'a,b\n1,2' }), '/api/admin/systems/:code/test': () => ({ given: {} }),
  '/api/admin/usage': (_, v) => ({ scope: 'project', id: v.id, per: 'day', jobs: 1 }), '/api/admin/people': () => ({}), '/api/admin/people/:id/close': () => ({}), '/api/admin/people/:id/role': () => ({ role: 'user' }), '/api/admin/people/:id/temp-password': () => ({}),
  '/api/admin/projects': (t) => ({ id: 'taken', name: 'ยืมเจ้าของ', about: 'x', ownerId: Number(t.person) }), '/api/admin/projects/:project/owner': (t) => ({ userId: Number(t.person) }), '/api/admin/projects/:project/status': () => ({ status: 'archived' }),
  '/api/admin/projects/:project/members': (t) => ({ userId: Number(t.person), role: 'user' }), '/api/admin/projects/:project/members/:userId/remove': () => ({}),
  '/api/workflows/:id': () => ({ why: 'จากคนนอก', changes: { maxLength: 100 } }), '/api/workflows/:id/try': () => ({ version: 'v1', message: 'x' }), '/api/evals': () => ({ version: 'v1' }), '/api/evals/cases': () => ({ message: 'x', reply: 'x', expect: 'pass', name: 'x' }),
  '/api/draft/try': () => ({ input: { q: 'x' } }), '/api/draft/test': () => ({}), '/api/draft/publish': () => ({ why: 'x' }), '/api/draft/from': () => ({ version: 'v1' }), '/api/ai/settings': () => ({}), '/api/mcp-keys': (t) => ({ userId: Number(t.person), label: 'แอบออก' }), '/api/mcp-keys/:id/revoke': () => ({}),
  '/api/my/connections': () => ({ client: 'claude', brain: true }), '/api/my/mcp-keys': () => ({ label: 'จากคนนอก' }), '/api/my/mcp-keys/:id/revoke': () => ({}), '/api/admin/access/:project': (t) => ({ userId: Number(t.person), doors: 'both' }), '/api/admin/people/:id/department': () => ({ department: '' }),
  '/api/versions/live': () => ({ version: 'v2', reason: 'จากคนนอก', against: 'v1' }), '/api/versions/rollback': () => ({ reason: 'จากคนนอก', against: 'v1' }),
  '/api/release-policy': (_, v) => ({ mode: 'risk', projects: [v.id], reason: 'จากคนนอก' }),
  '/api/reviews': () => ({ version: 'v2', note: 'x' }), '/api/reviews/:id/approve': () => ({ against: 'v1', reason: 'x' }), '/api/reviews/:id/return': () => ({ reason: 'จากคนนอก' }),
  '/api/project-files/:project': () => ({ path: 'brain/จากคนนอก.md', value: 'จากคนนอก', base: null }), '/api/project-files/:project/remove': () => ({ path: 'brain/นโยบายและข้อมูล.md', base: 'x' }),
  '/api/admin/projects/:project/remove': () => ({ reason: 'จากคนนอก' }), '/api/deleted/restore': (_, v) => ({ entry: `20261227-120000__${v.id}` }), '/api/projects/:project/remove': () => ({}), '/api/projects': (_, v) => ({ name: 'จากของเขา', about: 'x', from: v.id }),
  '/api/admin/reviews/:id/live': () => ({ against: 'v1' }), '/api/admin/reviews/:id/approve': () => ({ against: 'v1', reason: 'x' }), '/api/admin/reviews/:id/return': () => ({ reason: 'จากคนนอก' }),
  // ----- M5 -----
  '/api/evals/important': () => ({ id: 'r1', on: true }),
  '/api/notes': () => ({ name: 'จากคนนอก', text: 'x', seen: null }),
  '/api/notes/stand': () => ({ id: 'note-x', what: 'approve', seen: 'x' }),
  '/api/notes/find': () => ({ question: 'คืนเงิน' }),
  '/api/project-skills': () => ({ name: 'x', text: 'x' }), '/api/project-skills/stand': () => ({ id: 'x', what: 'approve', seen: 1 }),
  '/api/architect/draft': () => ({ brief: 'ทำรายงาน' }),
  '/api/architect/bind': () => ({ tool: 'made:none@1' }),
  '/api/architect/stop': () => ({}),
  '/api/architect/change': () => ({ draft: { steps: [], fields: [], cases: [] }, words: 'แก้' }),
  '/api/architect/lay': () => ({ draft: { steps: [], fields: [], cases: [] }, ops: [] }),
  '/api/architect/apply': () => ({ run: 'R-none', ticked: [], print: 'x' }),
  '/api/studio/projects/:project/versions': () => ({ base: 'none', note: 'x' }), '/api/studio/projects/:project/versions-restore': () => ({ version: 1, base: 'none' }),
  '/api/architect/undo': () => ({ run: 'R-none' }), '/api/architect/ask': () => ({ words: 'ขั้นนี้ทำอะไร' }), '/api/architect/talk': () => ({ words: 'ขั้นนี้ทำอะไร' }), '/api/studio/projects/:project/leave': () => ({}), '/api/architect/propose': () => ({ words: 'เพิ่มขั้นตรวจความยาว' }), '/api/architect/decide': () => ({ run: 'R-none', what: 'apply', print: '' }),
  '/api/studio/canvas': () => ({ base: '', canvas: { groups: [] } }),
  '/api/studio/draft': () => ({ base: '', draft: { steps: [], fields: [] }, canvas: {}, label: 'x' }),
  '/api/studio/about': () => ({ base: '', goal: 'From outside.', label: 'x' }),
  '/api/studio/turn': () => ({ what: 'undo' }),
  '/api/studio/projects/:project/tests': () => ({}), '/api/studio/projects/:project/tests/:run': () => ({ what: 'stop' }), '/api/studio/projects/:project/sessions': () => ({}), '/api/studio/projects/:project/sessions/:session': () => ({ what: 'end' }),
  '/api/studio/projects/:project/answers': () => ({ base: 'x', answers: [{ id: 'goal', value: 'Taken over by somebody' }] }), '/api/studio/projects/:project/thread': () => ({}), '/api/studio/projects/:project/choice': () => ({ provider: 'claude', model: 'claude-sonnet-5-6', effort: 'low' }), '/api/studio/projects/:project/note': () => ({ run: 'R-x', what: 'save', name: 'x', kind: 'note', text: 'x' }), '/api/studio/projects/:project/words': () => ({ what: 'save', kind: 'note', id: 'x', name: 'x', content: 'x', seen: null, begun: null, base: null, mark: 'mark-out-1' }), '/api/studio/projects/:project/archive': () => ({}), '/api/studio/projects/:project/restore': () => ({}), '/api/studio/projects/:project/delete': (_, v) => ({ name: v.id, print: '' }),
  '/api/architect/discard': () => ({ run: 'R-none' }),
  '/api/architect/test': () => ({ run: 'R-none' }),
  '/api/architect/mend': () => ({ step: 's1', input: 'from', from: 'field:f1' }),
  '/api/architect/english': () => ({ text: 'ตอบสั้น' }),
  '/api/admin/app-agents/:id': () => ({ on: true }),
  // ----- made tools (made/) -----
  '/api/made/propose': () => ({ spec: { id: 'from-outside', name: 'x', purpose: 'x', inputs: [], outputs: [{ id: 'o', name: 'o', kind: 'text' }], runtime: '3.12.0' }, requirement: 'x' }),
  '/api/made/:id/build': () => ({ print: 'x', version: 1 }),
  '/api/made/:id/code': () => ({ code: 'def run(inputs, files, out):\n    return {}', from: 'x' }),
  '/api/made/:id/repair': () => ({ words: 'x' }),
  '/api/made/:id/register': () => ({ print: 'x' }),
  '/api/made/:id/off': () => ({ why: 'x' }),
};
// writes that name nothing of anyone else: only one's own company can be meant, so there is nothing to aim at
const AIMS_AT_NOBODY = ['/api/ai/runtime/check', '/api/ai/operator', '/api/admin/people', '/api/ai/settings', '/api/my/connections', '/api/my/mcp-keys', '/api/admin/app-agents/:id']; // a report goes to one's own company; a project one is not in is dropped from it (reports.ts sendReport)
const WRITES = ROUTES.filter((r) => r.method !== 'GET');

/** every address of a route aimed at the victim's things: its project, its people, its jobs and so on, each id tried everywhere */
function aimed(route: string, t: Things, victim: Place): string[] {
  // reviews and people have plain numbers, which name something of one's own at another kind of address: those go only where they belong
  const ids = /reviews|requests/.test(route) ? [t.review] : /people|builders/.test(route) ? [t.person] : /batches/.test(route) ? [t.batch] : [t.job, t.waiting, t.trial, t.key, t.question];
  let urls = [route.replace(':project', victim.id).replace(':userId', t.person).replace(':code', t.system)];
  if (route.includes(':id')) urls = ids.flatMap((id) => urls.map((u) => u.replace(':id', encodeURIComponent(id))));
  return urls.map((u) => u.replace(/:\w+/, 'x'));
}
/** all of what is kept, but for sessions and the time a key was last used; and the files of every project */
function everything(): Record<string, string> {
  const { db } = app.context, kept: Record<string, string> = {};
  for (const { name } of db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> 'sessions'").all() as { name: string }[]) {
    (db.prepare(`SELECT * FROM ${name}`).all() as any[]).forEach((row, i) => { const { last_used_at: _, ...rest } = row; kept[`${name} ${row.id ?? i}`] = JSON.stringify(rest); });
  }
  const dir = app.context.config.projectsDir;
  for (const f of fs.readdirSync(dir, { recursive: true, encoding: 'utf8' })) if (fs.statSync(path.join(dir, f)).isFile()) kept[`file ${f}`] = fs.readFileSync(path.join(dir, f), 'utf8');
  return kept;
}
const changed = (a: Record<string, string>, b: Record<string, string>) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => a[k] !== b[k]);

test('every write is known here: a new one must say what an outsider would send', () => {
  assert.deepEqual(WRITES.map((r) => r.path).filter((p) => !BODY[p]), []);
});

test('an outsider writes nothing: not from another company, not from another project of the same company; the latest app\'s own addresses too', async (t) => {
  const [first, second, clinic] = PLACES;
  const tries: [string, Place, Place][] = [ // who, where they belong, whose things they are after
    ...(['clinic-admin', 'clinic-builder', 'clinic-staff'] as const).flatMap((who): [string, Place, Place][] => [[who, clinic, first], [who, clinic, second]]),
    ['builder', first, second], ['staff', first, second], ['builder2', second, first], ['admin', first, clinic],
  ];
  const before = everything(), let_in: string[] = [], roleOf = (who: string) => (/admin/.test(who) ? 'admin' : /builder/.test(who) ? 'builder' : 'user') as Role;
  let asked = 0;
  for (const [who, home, victim] of tries) {
    const them = things[victim.id];
    for (const route of ROUTES) {
      const body = route.method === 'GET' ? undefined : BODY[route.path](them, victim), aims = /:/.test(route.path);
      // standing in the victim's project: never theirs, whatever the route
      if (!route.company) for (const url of aimed(route.path, them, victim).slice(0, 8)) {
        const r = await as[who].in(victim.id).call(route.method, url, body) as Answer; asked += 1;
        if (r.status !== 404) let_in.push(`${who} ${route.method} ${url} in ${victim.id} → ${r.status}`);
      }
      // standing at home, with ids, or names in the body, that are the victim's
      if (!aims && (!route.company || route.method === 'GET' || AIMS_AT_NOBODY.includes(route.path))) continue;
      for (const url of aimed(route.path, them, victim)) {
        const r = await as[who].in(home.id).call(route.method, url, body) as Answer; asked += 1;
        // whoever may do this at home is told "not found", so nobody learns that it exists elsewhere; the others are refused by role first (not when the
        // address itself says which project: then it is "not found" for everybody who is not in it)
        const may = can(roleOf(who), route.needs) || (roleOf(who) === 'builder' && BUILDER_LATEST.includes(route.needs));
        if (r.status !== (may || route.inPath ? 404 : 403)) let_in.push(`${who} ${route.method} ${url} at home → ${r.status} ${r.data.error ?? ''}`);
      }
    }
    for (const url of [`/api/files/${victim.id}/picture.png`]) { const r = await fetch(app.url + url, { headers: { cookie: as[who].cookie } }); asked += 1; if (r.status !== 404) let_in.push(`${who} GET ${url} → ${r.status}`); }
  }
  t.diagnostic(`${asked} requests`);
  assert.deepEqual(let_in, []);
  assert.deepEqual(changed(before, everything()).filter((k) => !k.startsWith('mcp_calls')), [], 'and nothing is different after');
});

test('a key for an AI outside opens only what its person may open: every tool, by the id and by the name of somebody else\'s project', async () => {
  const said: string[] = [];
  for (const mine of PLACES) for (const theirs of PLACES.filter((p) => p !== mine)) for (const project of [theirs.id, `ตอบลูกค้า ${theirs.id}`]) for (const [tool, more] of [['brain_search', { query: 'คืนเงิน' }], ['brain_read', { note: 'คืนเงิน' }], ['brain_map', {}]] as const) {
    const r = await app.anonymous().call('POST', '/api/mcp/call', { tool, client: 'เทส', arguments: { ...more, project } }, { authorization: `Bearer ${things[mine.id].secret}` });
    if (r.data.isError !== true || !/no such project/.test(r.data.text) || r.data.notes.length) said.push(`${mine.builder} ${tool} ${project} → ${r.data.text.slice(0, 60)}`);
  }
  assert.deepEqual(said, []);
});

test('the wrong role: each route of the latest app refuses who the table leaves out, before it looks at anything', async () => {
  const people: [Role, string][] = [['user', 'staff'], ['builder', 'builder'], ['admin', 'admin']], before = everything(), wrong: string[] = [];
  for (const [role, who] of people) for (const route of ROUTES) {
    const may = can(role, route.needs) || (role === 'builder' && (BUILDER_LATEST.includes(route.needs) || ['version.deliver', 'version.setLive'].includes(route.needs)));
    if (may) continue;
    const r = await as[who].in('first-reply').call(route.method, route.path.replace(':project', route.inPath ? 'first-reply' : 'x').replace(/:\w+/g, 'x'), route.method === 'GET' ? undefined : {}) as Answer;
    if (r.status !== 403 || !isThaiSentence(r.data.error)) wrong.push(`${role} ${route.method} ${route.path} → ${r.status}`);
  }
  for (const [, who] of people) for (const route of OWNER_ROUTES) { const r = await as[who].call(route.method, route.path.replace(':table', 'jobs').replace(/:\w+/g, 'x'), route.method === 'GET' ? undefined : {}); if (r.status !== 403) wrong.push(`${who} ${route.path} → ${r.status}`); }
  for (const route of ROUTES) { const r = await as.owner.in('first-reply').call(route.method, route.path.replace(/:\w+/g, 'x'), route.method === 'GET' ? undefined : {}); if (r.status !== 404) wrong.push(`owner ${route.method} ${route.path} → ${r.status}`); }
  assert.deepEqual(wrong, []);
  assert.deepEqual(changed(before, everything()), []);
});

test('a trial job never answers at the address of a real one, not even to who sent it or to the admin', async () => {
  const t = things['first-reply'], builder = as.builder.in('first-reply'), admin = as.admin.in('first-reply'), wrong: string[] = [];
  const expect404 = async (who: string, c: Client, method: string, url: string, body?: unknown) => { const r = await c.call(method, url, body); if (r.status !== 404) wrong.push(`${who} ${method} ${url} → ${r.status}`); };
  for (const [who, c] of [['builder', builder], ['admin', admin]] as const) {
    for (const route of ROUTES.filter((r) => r.path.startsWith('/api/jobs/:id'))) await expect404(who, c, route.method, route.path.replace(':id', t.trial), route.method === 'GET' ? undefined : BODY[route.path](t, PLACES[0]));
  }
  assert.deepEqual(wrong, []);
  for (const url of ['/api/jobs', '/api/jobs?mine=true']) for (const c of [builder, admin]) {
    assert.ok(!JSON.stringify(ok(await c.get(url)).data).includes(t.trial), `${url} shows a trial job`);
  }
});

test('a paused project: its people reach nothing in it but their own jobs to read, no picture, no notes for an AI outside, and nothing changes', async () => {
  const t = things['first-reply'];
  ok(await as.admin.post('/api/admin/projects/first-reply/status', { status: 'archived', reason: 'ปิดร้านชั่วคราว', against: 'v1' }));
  const before = everything(), wrong: string[] = [];
  try {
    for (const who of ['builder', 'staff']) for (const route of ROUTES.filter((r) => !r.company && !r.whilePaused)) {
      const r = await as[who].in('first-reply').call(route.method, route.path.replace(':id', t.waiting).replace(':project', 'first-reply').replace(/:\w+/g, 'x'), route.method === 'GET' ? undefined : BODY[route.path](t, PLACES[0])) as Answer;
      if (r.status !== 409 || !/พักอยู่/.test(r.data.error)) wrong.push(`${who} ${route.method} ${route.path} → ${r.status}`);
    }
    for (const who of ['builder', 'staff']) for (const url of ['/api/files/first-reply/picture.png']) { const r = await fetch(app.url + url, { headers: { cookie: as[who].cookie } }); if (r.status !== 409) wrong.push(`${who} ${url} → ${r.status}`); }
    assert.deepEqual(wrong, []);
    const notes = await app.anonymous().call('POST', '/api/mcp/call', { tool: 'brain_search', client: 'เทส', arguments: { query: 'คืนเงิน', project: 'first-reply' } }, { authorization: `Bearer ${t.secret}` });
    assert.equal(notes.data.isError, true, JSON.stringify(notes.data).slice(0, 200));
    assert.deepEqual(changed(before, everything()).filter((k) => !k.startsWith('mcp_calls')), []);
    assert.equal((await as.staff.in('first-reply').get(`/api/jobs/${t.waiting}`)).status, 200, 'their own job stays readable');
  } finally { ok(await as.admin.post('/api/admin/projects/first-reply/status', { status: 'active' })); }
});

test('a closed account: the open window stops at the next press on every address, and so does its key for an AI outside', async () => {
  const t = things['first-reply'], key = oldKey(app, Number(idOf('staff')), 'ของพนักงาน').key;
  ok(await as.admin.post(`/api/admin/people/${idOf('staff')}/close`));
  const before = everything(), wrong: string[] = [];
  for (const route of [...ROUTES, ...OWNER_ROUTES, { method: 'GET', path: '/api/me' }, { method: 'POST', path: '/api/me/password' }, { method: 'GET', path: '/api/files/first-reply/picture.png' }]) {
    const r = await as.staff.in('first-reply').call(route.method, route.path.replace(':id', t.waiting).replace(/:\w+/g, 'x'), route.method === 'GET' ? undefined : BODY[route.path]?.(t, PLACES[0]) ?? {});
    if (r.status !== 401) wrong.push(`${route.method} ${route.path} → ${r.status}`);
  }
  assert.deepEqual(wrong, []);
  assert.equal((await app.anonymous().post('/api/login', { username: 'staff', password: app.passwords.staff })).status, 401);
  assert.equal((await app.anonymous().call('GET', '/api/mcp/tools', undefined, { authorization: `Bearer ${key}` })).status, 401);
  assert.deepEqual(changed(before, everything()), []);
});
