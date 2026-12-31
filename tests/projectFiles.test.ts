// Pictures and videos for the map: only people in the project get them, and never a file outside its media folder.
// Also: projects kept outside the repo (privateProjectsDir) join the list, and a project with a map but no workflow
// can be looked at, not run.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.ts';

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b60000000049454e44ae426082', 'hex');
let app: Awaited<ReturnType<typeof startTestApp>>;
let outside: string;

before(async () => {
  // a made-up project in a second folder, as privateProjectsDir would give: a map, no workflow, one picture
  outside = fs.mkdtempSync(path.join(os.tmpdir(), 'touchstone-private-'));
  const dir = path.join(outside, 'look-only');
  fs.mkdirSync(path.join(dir, 'media', 'shots'), { recursive: true });
  fs.mkdirSync(path.join(dir, 'brain'));
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify({ id: 'look-only', name: 'ดูอย่างเดียว', about: 'ทดสอบ', order: 9, owner: 'builder2', members: { builder2: 'builder' } }));
  fs.writeFileSync(path.join(dir, 'map.json'), JSON.stringify({ goal: 'ทดสอบ', steps: [{ id: 'S1', name: 'ภาพ', at: [0, 0], who: 'AI', does: 'วาด', why: 'ทดสอบ', takes: '-', gives: '-', built: true, media: { kind: 'image', files: ['shots/a.png'] }, workflows: [{ id: 'draw', name: 'วาด', when: 'ทุกครั้ง', built: true, version: 'v1' }] }], flows: [], back: [] }));
  fs.writeFileSync(path.join(dir, 'todo.json'), JSON.stringify([{ group: 'asked', title: 'ของที่เคยขอ' }]));
  fs.writeFileSync(path.join(dir, 'media', 'shots', 'a.png'), PNG);
  fs.writeFileSync(path.join(dir, 'secret.png'), PNG);
  fs.symlinkSync(path.join(dir, 'secret.png'), path.join(dir, 'media', 'link.png'));
  app = await startTestApp({ privateProjectsDir: outside });
});
after(async () => { await app.stop(); fs.rmSync(outside, { recursive: true, force: true }); });

const raw = (client: { cookie: string; url: string }, p: string) => fetch(client.url + p, { headers: client.cookie ? { cookie: client.cookie } : {} });

test('a person in the project gets the picture; someone not in it, or not logged in, does not', async () => {
  const member = await raw(await app.login('builder2'), '/api/files/look-only/shots/a.png');
  assert.equal(member.status, 200);
  assert.equal(member.headers.get('content-type'), 'image/png');
  assert.equal((await raw(await app.login('staff'), '/api/files/look-only/shots/a.png')).status, 404, 'not in it: "not found"');
  assert.equal((await raw(app.anonymous(), '/api/files/look-only/shots/a.png')).status, 401);
  assert.equal((await raw(await app.login('admin'), '/api/files/look-only/shots/a.png')).status, 200);
});

test('no way out of the media folder: "..", encoded "..", a link that points outside, or a file type that is not media', async () => {
  const member = await app.login('builder2');
  for (const p of ['/api/files/look-only/../secret.png', '/api/files/look-only/%2e%2e/secret.png', '/api/files/look-only/shots/%2e%2e%2f%2e%2e%2fsecret.png',
    '/api/files/look-only/link.png', '/api/files/look-only/..%2fproject.json', '/api/files/look-only/shots/a.png%00.png']) {
    assert.equal((await raw(member, p)).status, 404, p);
  }
});

test('a video can be asked for in parts, as browsers do', async () => {
  const member = await app.login('builder2');
  const part = await fetch(`${app.url}/api/files/look-only/shots/a.png`, { headers: { cookie: member.cookie, range: 'bytes=0-7' } });
  assert.equal(part.status, 206);
  assert.equal((await part.arrayBuffer()).byteLength, 8);
});

test('no answer with something of a company may be kept by the browser: the next person to sign in there would get it without the server being asked', async () => {
  const member = await app.login('builder2'), headers = { cookie: member.cookie, 'x-touchstone-project': 'look-only' };
  for (const [p, more, status] of [['/api/files/look-only/shots/a.png', {}, 200], ['/api/files/look-only/shots/a.png', { range: 'bytes=0-7' }, 206], ['/api/files/look-only/none.png', {}, 404], ['/api/me', {}, 200]] as const) {
    const said = await fetch(app.url + p, { headers: { ...headers, ...more } });
    assert.deepEqual([said.status, said.headers.get('cache-control')], [status, 'no-store'], p);
    await said.arrayBuffer();
  }
  // every other way out of the server is seen here: a new one must say why it may be kept
  const server = path.join(import.meta.dirname, '..', 'server'), said = fs.readdirSync(server, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts')).flatMap((f) => [...fs.readFileSync(path.join(server, f), 'utf8').matchAll(/'Cache-Control': '([^']+)'/g)].map((m) => `${f} ${m[1]}`));
  assert.deepEqual(said.sort(), ['app.ts no-cache', 'app.ts no-store', 'app.ts no-store', 'owner/companyDelete.ts no-store', 'projectFiles.ts no-store', 'routes/m2-local.ts no-store', 'routes/m4-files.ts no-store', 'routes/m4-work.ts no-store', 'routes/m4-work.ts no-store', 'routes/m4-work.ts no-store'], 'app.ts twice: an answer, and the way to the sign-in page; no-cache: the files of the app itself, the same for everybody; m4-work: a batch, a try of a script, a file a made tool gave in a try (made-try): all of a company, none kept');
});
