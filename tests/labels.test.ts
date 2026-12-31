// Thai or English for the labels: the choice of a person, kept by the server.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startTestApp } from './helpers.ts';

let app: any;
before(async () => { app = await startTestApp({ latest: true, trialLogin: true }); });
after(() => app.stop());

test('the server takes th or en, from the person themself, also from one who must still set a password', async () => {
  const staff = await app.login('staff');
  assert.equal((await staff.post('/api/me/lang', { lang: 'en' })).data.lang, 'en');
  for (const lang of ['de', '', null, 1]) assert.equal((await staff.post('/api/me/lang', { lang })).status, 400);
  assert.equal((await staff.get('/api/me')).data.lang, 'en');
  assert.equal((await (await app.login('marketing')).get('/api/me')).data.lang, 'th', 'nobody else is touched');
  assert.equal((await app.anonymous().post('/api/me/lang', { lang: 'en' })).status, 401);
  await staff.post('/api/me/lang', { lang: 'th' });
  const admin = await app.login('admin'), made = (await admin.post('/api/admin/people', { username: 'lang-new', displayName: 'New Person', role: 'user' })).data, fresh = app.anonymous();
  const password = made.password ?? made.tempPassword; assert.ok(password, JSON.stringify(Object.keys(made)));
  assert.equal((await fresh.post('/api/login', { username: 'lang-new', password })).data.mustChangePassword, true);
  assert.equal((await fresh.post('/api/me/lang', { lang: 'en' })).data.lang, 'en');
});

