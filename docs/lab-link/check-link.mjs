#!/usr/bin/env node
// Conformance check of agentlab.link/1. No dependency.
//   node check-link.mjs package <file.agent.json|file.team.json>
//   node check-link.mjs harness <dotline checkout>               prints the digest
//   LAB_LINK_TOKEN=… node check-link.mjs api http://127.0.0.1:9026   (the token is read from the environment and never printed)
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const sha = (b) => crypto.createHash('sha256').update(b).digest('hex'), HEX = /^[0-9a-f]{64}$/;
const SECRET = /(sk-ant-|Bearer\s+[\w-]{20,}|\/Users\/[^\s"/]+|-----BEGIN [A-Z ]*PRIVATE KEY)/;
let bad = 0;
const ok = (yes, words) => { console.log(`${yes ? 'ok  ' : 'BAD '} ${words}`); if (!yes) bad++; return yes; };

export function checkPackage(bytes) {
  const text = bytes.toString('utf8'); let p; try { p = JSON.parse(text); } catch { return ok(false, 'is JSON'); }
  ok(!SECRET.test(text), 'holds no key, token or home folder');
  if (p.format === 'touchstone.team/1') {
    ok(/^[a-z0-9][a-z0-9.-]*$/.test(p.team ?? '') && Number.isInteger(p.version) && p.version > 0, 'team and version');
    ok(HEX.test(p.harness?.digest ?? ''), 'harness digest');
    const seats = Array.isArray(p.seats) ? p.seats : [];
    ok(seats.length > 0 && new Set(seats.map((s) => s.role)).size === seats.length, 'seats, each role once');
    for (const s of seats) ok(Boolean(s.role) && (s.empty === true || (s.source === 'lab' ? HEX.test(s.package_sha256 ?? '') : s.source === 'code' && s.version === 1 && /^[0-9a-f]{6}$/.test(s.print ?? ''))), `seat ${s.role}`);
    return;
  }
  if (!ok(p.format === 'touchstone.agent/1', 'format')) return;
  ok(/^[a-z0-9][a-z0-9-]*$/.test(p.agent ?? '') && Number.isInteger(p.version) && p.version > 0, 'agent and version');
  ok(typeof p.role === 'string' && p.role.length > 0, 'role');
  ok(Array.isArray(p.files) && p.files.some((f) => f.path === 'orders.md'), 'orders.md is there');
  for (const f of p.files ?? []) ok(typeof f.text === 'string' && sha(Buffer.from(f.text, 'utf8')) === f.sha256, `sha256 of ${f.path}`);
  ok(Array.isArray(p.tools) && p.permissions && p.permissions.network === false, 'tools and permissions are said');
  ok(HEX.test(p.harness?.digest ?? ''), 'harness digest');
  ok(!p.evidence || p.evidence.real === true, 'evidence, when there, is real');
}

export function harnessDigest(root) {
  const { files } = JSON.parse(fs.readFileSync(path.join(import.meta.dirname, 'harness-files.json'), 'utf8'));
  const about = fs.readdirSync(path.join(root, 'agents')).map((d) => `agents/${d}/about.json`).filter((f) => fs.existsSync(path.join(root, f)));
  const all = [...files, ...about].flatMap((f) => (f.endsWith('/') ? fs.readdirSync(path.join(root, f), { recursive: true }).map((x) => f + x).filter((x) => fs.statSync(path.join(root, x)).isFile()) : [f]));
  return sha([...new Set(all)].sort().map((f) => `${sha(fs.readFileSync(path.join(root, f)))}  ${f}\n`).join(''));
}

async function checkApi(base) {
  const token = process.env.LAB_LINK_TOKEN ?? '', at = `${base}/api/link/v1`;
  const get = (p, t = token) => fetch(at + p, { redirect: 'error', headers: t ? { Authorization: `Bearer ${t}` } : {} });
  ok((await get('/health', '')).status === 401, 'no token: 401');
  ok((await get('/catalog', 'wrong')).status === 401, 'wrong token: 401');
  ok([404, 405].includes((await fetch(`${at}/catalog`, { method: 'POST', headers: { Authorization: `Bearer ${token}` } })).status), 'no write address');
  const h = await get('/health').then((r) => r.json()); ok(h.contract === 'agentlab.link/1', 'health names the contract');
  const r = await get('/catalog'), c = await r.json(); ok(Array.isArray(c.items) && Boolean(r.headers.get('etag')), `catalog, ${c.items?.length} items, with an ETag`);
  for (const i of c.items ?? []) for (const v of i.versions) {
    const where = `/${i.kind}s/${i.id}/versions/${v.version}`, m = await get(where).then((x) => x.json()), a = await get(`${where}/artifact`);
    if (v.status !== 'approved') { ok(a.status === (v.status === 'withdrawn' ? 410 : 409), `${where} is ${v.status}: no artifact`); continue; }
    const bytes = Buffer.from(await a.arrayBuffer()), sum = sha(bytes);
    ok(sum === m.package?.sha256 && sum === m.approval?.package_sha256 && sum === a.headers.get('x-content-sha256'), `${where} bytes = manifest = approval`);
    checkPackage(bytes);
  }
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === import.meta.filename) {
  const [, , what, where] = process.argv;
  if (what === 'package') checkPackage(fs.readFileSync(where));
  else if (what === 'harness') console.log(harnessDigest(where));
  else if (what === 'api') await checkApi(where.replace(/\/$/, ''));
  else { console.log('package <file> | harness <checkout> | api <address>'); bad = 1; }
  if (what !== 'harness') console.log(bad ? `${bad} wrong` : 'all right');
  process.exit(bad ? 1 : 0);
}
