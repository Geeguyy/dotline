// The server takes a write only as JSON (server/app.ts guardWrite). A press with nothing to say, such as Revoke of a connection, sends an empty object: without it the answer was 415 and nothing was revoked.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';
import { api } from '../api.js';

test('a write with nothing to say is sent as JSON; a read has no body', async () => {
  const sent = [], was = globalThis.fetch; globalThis.fetch = async (path, o) => { sent.push(o); return new Response('{}', { status: 200 }); };
  try { await api('POST', '/api/my/mcp-keys/k1/revoke'); await api('GET', '/api/me'); await api('POST', '/x', { a: 1 }); } finally { globalThis.fetch = was; }
  assert.deepEqual(sent.map((o) => [o.body, o.headers['content-type']]), [['{}', 'application/json'], [undefined, undefined], ['{"a":1}', 'application/json']]);
});
test('the pages in front of the app and those of the Platform Admin send it the same way', () => {
  for (const f of ['../../../web/platform-admin/api.js', '../../../web/login/parts.js']) assert.match(fs.readFileSync(new URL(f, import.meta.url), 'utf8'), /\(method, path, body = method === 'GET' \? undefined : \{\}\)/, f);
});
