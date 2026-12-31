// a person who owns their projects and may build in them, for the tests of P1-A
import crypto from 'node:crypto';
import { makeOperator } from '../server/operator.ts';
import type { startTestApp } from './helpers.ts';
export async function ownerClient(app: Awaited<ReturnType<typeof startTestApp>>) {
  const password = crypto.randomBytes(12).toString('hex'); makeOperator(app.context.db, { username: 'test.operator', password, owner: 'owner', engineer: 'builder' });
  const me = app.anonymous(); await me.post('/api/login', { username: 'test.operator', password }); await me.post('/api/session/role', { role: 'engineer' }); return me;
}
