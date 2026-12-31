// What /api/me says of an app that is not the latest one.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { startTestApp } from './helpers.ts';

test('outside the latest app /api/me says so, also with the trial login', async () => {
  const normal = await startTestApp({ trialLogin: true });
  try {
    const me = (await (await normal.login('admin')).get('/api/me')).data;
    assert.deepEqual([me.trialLogin, me.latest], [true, false]);
  } finally { await normal.stop(); }
});

