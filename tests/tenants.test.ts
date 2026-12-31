// X1 for the projects people draw here (it grows in every milestone): two companies make an app of the same name on the pages, each with its draft, versions, jobs, requests and notices.
// Nobody of one company reaches anything of the other's, by its id or by asking in its name, and is told the same as for one that never was. A paused one notices nothing of the other's work.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { letIn, layFiles, LEAVE, settle, startTestApp, type Client } from './helpers.ts';

let app: Awaited<ReturnType<typeof startTestApp>>;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
const NAME = 'ถามเรื่องวันลา', WHO = { home: ['builder2', 'admin', 'staff'], clinic: ['clinic-builder', 'clinic-admin', 'clinic-staff'] } as const;
type Side = { maker: Client; admin: Client; staff: Client; id: string; job: string; follow: string };
const side = {} as Record<keyof typeof WHO, Side>;

before(async () => {
  app = await startTestApp({ latest: true, madeMode: 'stand-in' });
  for (const company of ['home', 'clinic'] as const) {
    const [maker, admin, staff] = await Promise.all(WHO[company].map((w) => app.login(w)));
    const { id } = ok(await maker.post('/api/projects', { name: NAME, about: company, from: 'draft' })), mine = maker.in(id);
    await layFiles(maker, id, LEAVE);
    ok(await mine.post('/api/draft/test')); ok(await mine.post('/api/draft/publish', {}));
    const asked = ok(await mine.post('/api/reviews', { version: 'v1', note: 'รุ่นแรก' }));
    ok(await admin.post(`/api/admin/reviews/${asked.id}/approve`, { against: '' }));
    ok(await mine.post('/api/versions/live', { version: 'v1', reason: 'พร้อมแล้ว', against: '' }));
    await letIn(app, admin, WHO[company][2], id);
    const { id: job } = ok(await staff.in(id).post('/api/jobs', { app: 'main', input: { question: 'ลาพักร้อนได้กี่วัน' } })); await settle(app);
    side[company] = { maker, admin, staff, id, job, follow: (app.context.db.prepare('SELECT follow FROM jobs WHERE id = ?').get(job) as any)?.follow };
  }
});
after(async () => { await app.stop(); });

test('X1 · what stands in the project of another company answers as what never was: draft, app, versions, jobs, files', async () => {
  for (const [here, there] of [['home', 'clinic'], ['clinic', 'home']] as const) for (const who of ['maker', 'admin', 'staff'] as const) {
    const me = side[here][who], them = side[there];
    for (const at of ['/api/draft', '/api/versions', `/api/jobs/${them.job}`, `/api/jobs/${them.job}/draft`, `/api/project-files/${them.id}`]) {
      const real = await me.in(them.id).get(at), never = await me.in('project-999').get(at.replace(them.id, 'project-999').replace(them.job, 'J-NEVERWAS'));
      assert.deepEqual([real.status, String(real.data.error).replace(them.id, '…').replace(them.job, '…')], [never.status, String(never.data.error).replace('project-999', '…').replace('J-NEVERWAS', '…')], `${here} ${who} ${at}`);
      assert.ok(real.status >= 400, `${here} ${who} ${at}`);
    }
    for (const [at, body] of [['/api/draft/try', { input: { question: 'x' } }], ['/api/draft/test', {}], ['/api/draft/publish', {}], ['/api/draft/from', { version: 'v1' }], ['/api/jobs', { app: 'main', input: { question: 'x' } }], [`/api/jobs/${them.job}/decision`, { decision: 'approve' }], ['/api/versions/live', { version: 'v1', reason: 'x', against: 'v1' }]] as [string, object][]) assert.ok((await me.in(them.id).post(at, body)).status >= 400, `${here} ${who} ${at}`);
  }
  assert.deepEqual((app.context.db.prepare('SELECT DISTINCT state FROM jobs').all() as any[]).map((j) => j.state), ['waiting'], 'nobody decided for another company');
});

test('X2 · two apps of one name are two apps; one company is paused and the other works on', async () => {
  ok(await side.clinic.admin.post(`/api/admin/projects/${side.clinic.id}/status`, { status: 'archived', reason: 'ปิดร้านชั่วคราว', against: 'v1' }));
  assert.equal((await side.clinic.staff.in(side.clinic.id).post('/api/jobs', { app: 'main', input: { question: 'ลาป่วยได้กี่วัน' } })).status, 409);
  const { id } = ok(await side.home.staff.in(side.home.id).post('/api/jobs', { app: 'main', input: { question: 'ลาป่วยติดกันต้องมีใบรับรองแพทย์ไหม' } })); await settle(app);
  assert.match(ok(await side.home.staff.in(side.home.id).get(`/api/jobs/${id}/draft`)).draft, /ใบรับรองแพทย์/);
});
