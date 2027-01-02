// What a person meets in the first hour with a fresh install (found by hand on 2 January 2027): each of these went wrong once.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { after, before, test } from 'node:test';
import { formOf, saveCase, wrongIn } from '../studio/live/cases.js';
import { layFiles, startTestApp, Client } from './helpers.ts';
import { ownerClient } from './p1aHelp.ts';

let app: Awaited<ReturnType<typeof startTestApp>>, me: Client;
const ok = (r: { status: number; data: any }) => { assert.equal(r.status, 200, JSON.stringify(r.data).slice(0, 400)); return r.data; };
before(async () => { app = await startTestApp({ latest: true } as any); me = await ownerClient(app); });
after(async () => { await app.stop(); });

test('the way from Platform Admin to Engineering is there at every width; only the button that folds the menu goes away', () => {
  const css = fs.readFileSync(new URL('../web/platform-admin/app.css', import.meta.url), 'utf8'), hidden = [...css.matchAll(/([^{}]*)\{\s*display:\s*none;?\s*\}/g)].flatMap((m) => m[1].split(',')).map((s) => s.trim());
  assert.ok(hidden.includes('.app .fold-btn')); assert.deepEqual(hidden.filter((s) => /\.nav-end$|#to-engineering$/.test(s)), []);
});
test('where the menu of Platform Admin is icons only, no two of them look the same', () => {
  const js = fs.readFileSync(new URL('../web/platform-admin/app.js', import.meta.url), 'utf8'), menu = [...js.match(/const MENU = .*/)![0].matchAll(/\['\w+', '(\w+)'\]/g)].map((m) => m[1]), icons = [...menu, js.match(/id: 'to-engineering'.*?icon\('(\w+)'\)/)![1]];
  assert.equal(icons.length, 8); assert.equal(new Set(icons).size, icons.length, icons.join(', '));
});
test('the file chosen on the form of a case is saved with it, and the case runs with it; what names no file of the project is refused', async () => {
  const id = ok(await me.post('/api/projects', { name: 'Photos', about: '', from: 'draft' })).id as string, form = [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }, { id: 'note', name: 'Note', kind: 'long' }];
  await layFiles(me, id, { 'draft/flow.json': { outputs: [{ id: 'note', name: 'Note', kind: 'text', from: 'field:note' }], steps: [{ id: 'short', name: 'Short', who: 'code', kind: 'check', from: 'field:note', check: [{ rule: 'length', max: 20 }], onFail: { do: 'stop' } }] }, 'draft/form.json': { fields: form }, 'draft/cases.json': { cases: [] } });
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]), up = await fetch(`${app.url}/api/uploads?project=${id}&field=photo&name=cup.png&for=case`, { method: 'POST', headers: { cookie: me.cookie, 'content-type': 'application/octet-stream' }, body: new Uint8Array(png) }); assert.equal(up.status, 200, await up.clone().text());
  const { id: file, name, bytes } = await up.json() as any, files = form.filter((f) => f.kind === 'file'), words = form.filter((f) => f.kind !== 'file'), seen = async () => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id);
  const save = async (one: object) => { const now = await seen(), { rows } = saveCase(now.draft.cases, words, null, { ...formOf(null, words, files), name: 'A cup', given: { note: 'A blue cup' }, expect: 'blue', files: { photo: one } }, new Date().toISOString(), files) as any; return me.in(id).post('/api/studio/draft', { base: now.seen, cases: rows, label: 'A case' }); };
  for (const bad of [{ id: '../draft/form.json', name, bytes }, { id: file, name: 7, bytes }, { id: file, name }]) assert.equal((await save(bad)).status, 400, JSON.stringify(bad));
  ok(await save({ id: file, name, bytes })); assert.deepEqual((await seen()).draft.cases.map((c: any) => [c.files.photo.id, c.input.photo]), [[file, 'cup.png']]);
  const at = `/api/studio/projects/${id}/tests`, run = ok(await me.post(at)).id; let r: any; for (let i = 0; i < 200; i += 1) { r = ok(await me.get(`${at}/${run}`)); if (r.state !== 'running') break; await new Promise((x) => { setTimeout(x, 25); }); }
  assert.deepEqual([r.state, r.cases[0].ok], ['done', true], JSON.stringify(r.cases[0]));
});
test('a case about the length alone is renamed and saved in a workflow that needs a file, and stays the case it was', async () => {
  const id = ok(await me.post('/api/projects', { name: 'Lengths', about: '', from: 'draft' })).id as string, files = [{ id: 'photo', name: 'Photo', kind: 'file', accept: 'image', must: true }], edge = { id: 'C-1', name: '21 characters', given: 'x'.repeat(21), input: {}, expect: '', not: [], reply: 'x'.repeat(21), edge: { step: 'short', n: 21 }, want: 'reject', off: null };
  await layFiles(me, id, { 'draft/flow.json': { outputs: [], steps: [{ id: 'write', name: 'Write', who: 'ai', kind: 'ai', does: 'Write.' }, { id: 'short', name: 'Short', who: 'code', kind: 'check', from: 'answer', check: [{ rule: 'length', max: 20 }], onFail: { do: 'stop' } }] }, 'draft/form.json': { fields: files }, 'draft/cases.json': { cases: [edge] } });
  const seen = async () => ok(await me.get('/api/studio/world')).projects.find((p: any) => p.id === id), now = await seen(), was = now.draft.cases[0], f = { ...formOf(was, [], files), name: 'One too many' }; assert.deepEqual(wrongIn(f, was, files), {});
  ok(await me.in(id).post('/api/studio/draft', { base: now.seen, cases: (saveCase(now.draft.cases, [], 'C-1', f, new Date().toISOString(), files) as any).rows, label: 'A case' })); const [kept] = (await seen()).draft.cases; assert.deepEqual([kept.name, kept.given, kept.edge, kept.files], ['One too many', edge.given, edge.edge, undefined]);
});
