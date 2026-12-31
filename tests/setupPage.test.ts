// The pages of the first opening as a person goes through them: the real web/login code against a real app, in the pretend tab of fakes/browser.ts. Four steps, and what a refresh, Back, an empty field or a wrong secret does. The program of the AI is a pretend one.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { after, before, beforeEach, test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { createUser } from '../server/auth.ts';
import { secretFile } from '../server/setup.ts';
import { clearTries } from '../server/tries.ts';
import { El, openBrowser } from './fakes/browser.ts';
import { startTestApp } from './helpers.ts';

const WEB = path.join(import.meta.dirname, '..', 'web'), FAKES = path.join(import.meta.dirname, 'fakes'), PASS = crypto.randomBytes(9).toString('hex'), g = globalThis as any;
// the addresses of the pages are files of web/, new ones for each load of a page
registerHooks({ resolve(name, context, next) { const load = context.parentURL?.match(/[?&]page=(\d+)$/)?.[1]; return /^\/(?:login|platform-admin)\//.test(name) ? { url: `${pathToFileURL(path.join(WEB, name))}?page=${load}`, shortCircuit: true } : load && name.startsWith('.') ? { url: `${new URL(name, context.parentURL).href.split('?')[0]}?page=${load}`, shortCircuit: true } : next(name, context); } });

let app: Awaited<ReturnType<typeof startTestApp>>, tab: ReturnType<typeof openBrowser>, secret = '', loads = 0, went: string | null = null, sent: { path: string; body: string }[] = [], kept = '';
const $ = (id: string): El => { const x = g.document.getElementById(id); assert.ok(x, `no #${id} in: ${main().textContent}`); return x; }, main = (): El => g.document.getElementById('main'), step = () => main().querySelector('.step')?.textContent, title = () => main().querySelector('h1')?.textContent;
const type = (x: Record<string, string>) => { for (const [id, v] of Object.entries(x)) { $(id).value = v; $(id).dispatchEvent(new Event('input')); } };
const until = async (what: () => unknown) => { for (let i = 0; i < 300 && !what(); i += 1) await new Promise((r) => { setTimeout(r, 20); }); assert.ok(what(), `waited for ${what}, at: ${main().textContent}`); };
const press = async (id: string) => { $(id).click(); await tab.calm(); };
const wrong = () => main().querySelectorAll('.field.bad').map((x) => x.querySelector('input')!.id);
/** the tab opens an address as a browser does: where the server leads to, and the page there from the start */
async function open(at: string): Promise<string> {
  const to = await tab.ask(at, { redirect: 'manual' }), next = to.headers.get('location'); await to.text(); if (next) return open(next);
  assert.equal(to.status, 200); went = null; g.document.body.replaceChildren(); const m = new El('main'), top = new El('div'); m.setAttribute('id', 'main'); g.document.body.append(top, m); g.document.activeElement = g.document.body;
  g.location = { pathname: at.split('?')[0], search: at.includes('?') ? `?${at.split('?')[1]}` : '', hash: '', replace: (x: string) => { went = x; } };
  if (!at.startsWith('/platform-admin/') || at.endsWith('/connect.html')) { await import(`${pathToFileURL(path.join(WEB, 'login', at.endsWith('/connect.html') ? 'connect.js' : 'login.js'))}?page=${++loads}`); await tab.calm(); }
  return at;
}
const first = async () => { type({ secret }); await press('door-go'); }, second = async () => { type({ name: 'First Person', username: 'first.person', password: PASS }); await press('door-go'); };

before(async () => {
  app = await startTestApp({ latest: true, setup: true, samples: false, aiOperator: 'own', realCallShare: null, claudeTokenFile: null, codexHome: null, claudeBin: path.join(FAKES, 'claude.mjs'), codexBin: path.join(FAKES, 'no-such-program') });
  secret = fs.readFileSync(secretFile(app.context.config), 'utf8').trim(); tab = openBrowser(app.url);
  g.document.createTextNode = (x: string) => { const el = new El('i'); el.append(x); return el.firstChild; };
  for (const x of [g.localStorage, g.sessionStorage]) { const put = x.setItem; x.setItem = (k: string, v: string) => { kept += `${k}=${v}\n`; put(k, v); }; }
  const ask = g.fetch; g.fetch = (p: string, o: any = {}) => { sent.push({ path: p, body: o.body ?? '' }); return ask(p, o); };
});
beforeEach(() => { sent = []; clearTries(app.context.db, 'setup'); });
after(async () => { tab.close(); await app.stop(); });

test('step 1: an empty app leads here; an empty and a wrong secret go no further, the right one does', async () => {
  assert.equal(await open('/'), '/setup'); assert.equal(step(), 'Step 1 of 4'); assert.equal(g.document.activeElement.id, 'secret');
  await press('door-go'); assert.deepEqual([wrong(), sent.filter((x) => x.body)], [['secret'], []], 'an empty field is not sent');
  type({ secret: 'not-this-one' }); await press('door-go'); assert.deepEqual([step(), wrong(), g.document.activeElement.id], ['Step 1 of 4', ['secret'], 'secret']); assert.match($('secret-err').textContent, /not right/);
  await first(); assert.deepEqual([step(), title(), g.document.activeElement.id], ['Step 2 of 4', 'Create your account', 'name']);
});
test('step 2 and 3: empty and wrong fields are named and nothing is made; Back keeps what was typed', async () => {
  await press('door-go'); assert.deepEqual([wrong(), step()], [['name', 'username', 'password'], 'Step 2 of 4']);
  type({ name: 'F', username: 'No Spaces', password: 'short' }); await press('door-go'); assert.deepEqual([wrong(), step()], [['name', 'username', 'password'], 'Step 2 of 4']);
  await second(); assert.deepEqual([step(), title()], ['Step 3 of 4', 'Name your workspace']);
  await press('door-go'); assert.deepEqual([wrong(), step()], [['company'], 'Step 3 of 4']); type({ company: 'x' }); await press('door-go'); assert.deepEqual(wrong(), ['company']);
  await press('door-back'); assert.deepEqual([step(), $('username').value, $('password').value], ['Step 2 of 4', 'first.person', PASS]); await press('door-back'); assert.deepEqual([step(), $('secret').value, main().querySelector('#door-back')], ['Step 1 of 4', secret, null]);
  assert.equal((app.context.db.prepare('SELECT COUNT(*) AS n FROM users').get() as any).n, 0);
});
test('a refresh in the middle begins again at step 1 with empty fields, nothing was kept in the browser, and the secret still works', async () => {
  await first(); await second(); assert.equal(step(), 'Step 3 of 4');
  await open('/setup'); assert.deepEqual([step(), $('secret').value], ['Step 1 of 4', '']);
  assert.equal(kept, ''); assert.ok(sent.every((x) => !x.path.includes(secret) && !x.path.includes(PASS)));
  await first(); assert.equal(step(), 'Step 2 of 4');
});
test('the end of step 3 makes the account and signs in with what was typed; a server that says no to an earlier field leads back to it', async () => {
  await second(); $('company').value = 'Small Workshop'; const ask = g.fetch; g.fetch = async (p: string, o: any) => (p === '/api/setup' && o.body ? new Response(JSON.stringify({ error: 'Another name, please.', field: 'username' }), { status: 400 }) : ask(p, o));
  await press('door-go'); g.fetch = ask; assert.deepEqual([step(), wrong(), $('username-err').textContent], ['Step 2 of 4', ['username'], 'Another name, please.']);
  await press('door-go'); assert.deepEqual([step(), $('company').value], ['Step 3 of 4', 'Small Workshop']);
  await press('door-go'); await until(() => went); assert.equal(went, '/platform-admin/connect.html'); assert.deepEqual(sent.filter((x) => x.body).slice(-2).map((x) => x.path), ['/api/setup', '/api/login']);
  assert.ok(sent.every((x) => !x.path.includes(secret) && !x.path.includes(PASS))); assert.equal(kept, '');
});
test('step 4: the states are the server’s; Connect opens the sign-in of the program; a refresh stays here; both ends go into the app', async () => {
  assert.equal(await open(went!), '/platform-admin/connect.html'); await until(() => main().querySelector('#ai-claude')?.getAttribute('data-state') === 'signed_out'); await until(() => $('ai-codex').getAttribute('data-state') === 'not_installed');
  assert.deepEqual([step(), title(), $('door-go').textContent], ['Step 4 of 4', 'Connect your AI', 'Skip for now']); assert.equal(main().querySelector('#codex-connect'), null); assert.match($('ai-codex').querySelector('a')!.getAttribute('href')!, /^https:\/\/developers\.openai\.com\/codex/);
  await press('door-go'); assert.equal(went, '/platform-admin/', 'skipped');
  await open('/platform-admin/connect.html'); await until(() => main().querySelector('#claude-connect')); await press('claude-connect'); await until(() => $('ai-claude').getAttribute('data-state') === 'signing_in'); assert.ok($('claude-cancel')); assert.equal($('door-go').textContent, 'Skip for now', 'not connected before the server says so');
  assert.equal(await open('/platform-admin/connect.html'), '/platform-admin/connect.html'); await until(() => main().querySelector('#ai-claude')?.getAttribute('data-state') === 'signing_in');
  fs.writeFileSync(path.join(app.context.config.localDir, 'ai', 'claude', 'config', 'finish'), 'ok'); await until(() => $('ai-claude').getAttribute('data-state') === 'connected'); assert.equal($('door-go').textContent, 'Enter dotline'); await press('door-go'); assert.equal(went, '/platform-admin/');
});
test('after the end setup does not open again, also with the used secret, and step 4 is only for who is signed in', async () => {
  assert.equal(await open('/setup'), '/login'); assert.equal(title(), 'Sign in'); assert.equal((await tab.ask('/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ secret, name: 'Other One', username: 'other.one', password: PASS, company: 'Other' }) })).status, 409);
  await tab.ask('/api/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }); assert.equal(await open('/platform-admin/connect.html'), '/login');
  await open('/login?ready=1'); assert.match(main().textContent, /account is ready/); type({ username: 'first.person', password: PASS }); await press('door-go'); assert.equal(went, '/platform-admin/connect.html', 'who had to sign in by hand still comes to step 4');
});
test('an account of older data that has no page in this version is told so where it signs in, and is not left signed in', async () => {
  const db = app.context.db, sentence = 'This account has no page in this version of dotline.', body = (x: object) => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(x) }), me = async () => (await tab.ask('/api/me')).status;
  const { company_id: companyId } = db.prepare("SELECT company_id FROM users WHERE role = 'builder'").get() as any, told = async () => { await until(() => main().textContent.includes(sentence)); assert.equal(went, null); assert.equal(await me(), 401); };
  for (const [username, role] of [['old.admin', 'admin'], ['old.staff', 'user'], ['new.builder', 'builder']] as const) createUser(db, { username, displayName: 'Old', role, password: PASS, companyId });
  // no page of this version sets a new password for them
  const temporary = () => db.prepare("UPDATE users SET must_change_password = 1, temp_until = '2999-01-01' WHERE username = 'new.builder'").run(); temporary();
  await tab.ask('/api/logout', body({}));
  for (const username of ['old.admin', 'old.staff', 'new.builder']) {
    await open('/login'); type({ username, password: PASS }); await press('door-go'); await told();
    // a session of before: the address of the app leads to the same card
    temporary(); await tab.ask('/api/login', body({ username, password: PASS })); assert.equal(await me(), 200); assert.equal(await open('/'), '/login?nopage'); await told();
  }
});
