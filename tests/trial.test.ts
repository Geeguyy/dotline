// "เข้าดูเป็น ..." buttons: only when this machine turns them on, only from this machine.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trialLoginAllowed } from '../server/auth.ts';
import { isThaiSentence, startTestApp } from './helpers.ts';

test('the rule: on, and from 127.0.0.1 itself; anything else is refused', () => {
  assert.equal(trialLoginAllowed(true, '127.0.0.1'), true);
  assert.equal(trialLoginAllowed(true, '::ffff:127.0.0.1'), true);
  assert.equal(trialLoginAllowed(false, '127.0.0.1'), false, 'off in the settings file');
  assert.equal(trialLoginAllowed(true, '10.0.0.5'), false, 'another computer');
  assert.equal(trialLoginAllowed(true, '::ffff:192.168.1.9'), false);
  assert.equal(trialLoginAllowed(true, undefined), false);
});

test('when the settings file does not turn it on, the server refuses and shows no buttons', async () => {
  const app = await startTestApp({ trialLogin: false });
  try {
    const anonymous = app.anonymous();
    assert.deepEqual((await anonymous.get('/api/login/options')).data, { trial: false, companies: [], accounts: [] });
    const r = await anonymous.post('/api/login/trial', { username: 'admin' });
    assert.equal(r.status, 403);
    assert.ok(isThaiSentence(r.data.error));
  } finally { await app.stop(); }
});

test('when on, one press logs in as a trial account, and switching needs no password', async () => {
  const app = await startTestApp({ trialLogin: true });
  try {
    const client = app.anonymous();
    const options = (await client.get('/api/login/options')).data;
    assert.deepEqual(options.accounts.map((a: any) => a.username), ['staff', 'builder', 'builder2', 'admin', 'marketing', 'warehouse', 'clinic-staff', 'clinic-builder', 'clinic-admin', 'clinic-appoint', 'repair-staff', 'repair-builder', 'repair-admin', 'repair-tech', 'owner']);
    assert.equal((await client.post('/api/login/trial', { username: 'staff' })).data.username, 'staff');
    assert.equal((await client.get('/api/me')).data.username, 'staff');
    assert.equal((await client.post('/api/login/trial', { username: 'admin' })).data.username, 'admin');
    assert.equal((await client.post('/api/login/trial', { username: 'someone-else' })).status, 404, 'only the trial accounts');
    assert.equal((await client.post('/api/login', { username: 'admin', password: app.passwords.admin })).status, 200, 'password login still works');
  } finally { await app.stop(); }
});
