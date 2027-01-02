// The name and the logo a person sees: dotline, drawn from one folder; the names a program uses stay.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
const ROOT = path.join(import.meta.dirname, '../../..'), read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const files = (dir) => fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true }).flatMap((e) => (e.name === 'test' || e.name === 'saved' || e.name === 'test-state' || e.name.includes('.test.') ? [] : e.isDirectory() ? files(`${dir}/${e.name}`) : /\.(js|ts|html|svg)$/.test(e.name) ? [`${dir}/${e.name}`] : []));
// what still reads what was made under the older name; the harness of the Lab link keeps every byte
const KEEP = ['server/config.ts', 'server/local/box.ts'];
test('no page and no answer of the server says the old name', () => {
  const said = [...files('studio'), ...files('web'), ...files('server'), 'mcp.ts'].filter((f) => !KEEP.includes(f) && !f.startsWith('server/architect/')).flatMap((f) => read(f).split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l) && /Touchstone/.test(l.replace(/ \/\/ .*$/, ''))).map((l) => `${f}: ${l.trim().slice(0, 120)}`));
  assert.deepEqual(said, []);
  assert.deepEqual(fs.readdirSync(path.join(ROOT, 'samples'), { recursive: true }).filter((f) => /\.(json|md)$/.test(f) && /Touchstone/.test(read(`samples/${f}`))), [], 'the samples');
});
test('what a person installs, types, copies and reads says dotline', () => {
  for (const f of ['package.json', 'package-lock.json', 'RELEASE.json']) assert.equal(JSON.parse(read(f)).name, 'dotline', f);
  assert.deepEqual(fs.readdirSync(ROOT).filter((f) => f.endsWith('.command')), ['Open dotline.command']);
  for (const f of ['.env.example', 'Open dotline.command', 'README.md', 'docs/AGENT-SLOTS.md', 'studio/settings/connect.js', 'studio/live/clientTest.js', 'studio/testing/setup.js']) assert.doesNotMatch(read(f), /touchstone/i, f);
  assert.match(read('mcp.ts'), /name: 'dotline', title: 'dotline'/); assert.match(read('studio/settings/connect.js'), /mcp add dotline .*DOTLINE_URL=.*DOTLINE_MCP_KEY=/);
  const names = [...files('server'), ...files('studio'), 'mcp.ts'].flatMap((f) => read(f).split('\n').filter((l) => /TOUCHSTONE_[A-Z]/.test(l)).map((l) => `${f}: ${l.trim().slice(0, 120)}`)); assert.deepEqual(names, [], 'an older name of a setting is read in one place, and told nowhere');
});
test('what ties the app to the Lab and to kept data stays', () => {
  assert.match(read('server/capability/engineer.ts'), /dotline-engineering\/1/); assert.match(read('server/appAgents/inbox.ts'), /'touchstone\.agent\/1'/); assert.match(read('server/config.ts'), /'Touchstone'/);
});
test('the older name stands only where something made under it is still opened, or where the Lab and the app agreed on it', () => {
  const MAY = { 'server/config.ts': /touchstone\.db|'Touchstone'/, 'server/env.ts': /TOUCHSTONE_/, 'server/owner/backup.ts': /touchstone\\\.db/, 'server/local/box.ts': /'Touchstone'/, 'server/app.ts': /x-touchstone-/, 'server/made/spec.ts': /touchstone\.tool\/1/, 'server/appAgents/inbox.ts': /touchstone\.agent\/1/, 'server/appAgents/link/import.ts': /touchstone\.team\/1/, 'server/studio/madeUp.ts': /'touchstone'/, 'studio/before.js': /touchstone\./, 'studio/theme.js': /\|touchstone\)/, 'mcp.ts': /TOUCHSTONE_/, 'web/platform-admin/theme.js': /touchstone\./, 'web/platform-admin/app.js': /touchstone\./ };
  const kept = (f, l) => MAY[f]?.test(l) || (f.startsWith('studio/') && /(?:['.])touchstone(?:Tool)?'/.test(l)); // studio: who does a step, as the drawing of a workflow keeps it
  const said = [...files('studio'), ...files('web'), ...files('server'), 'mcp.ts'].filter((f) => !f.startsWith('server/architect/')).flatMap((f) => read(f).split('\n').filter((l) => /touchstone/i.test(l) && !kept(f, l)).map((l) => `${f}: ${l.trim().slice(0, 120)}`)); assert.deepEqual(said, []);
});
test('what a browser kept under the older name is read until something newer is kept, and is never touched', async () => {
  const had = { 'touchstone.engineering.view.2': '{"theme":"dark"}' }, all = { ...had }, was = globalThis.localStorage; Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => all[k] ?? null, setItem: (k, v) => { all[k] = v; } } });
  try { const { readKept } = await import('../../before.js'); assert.equal(readKept('dotline.engineering.view.2'), '{"theme":"dark"}'); localStorage.setItem('dotline.engineering.view.2', '{}'); assert.equal(readKept('dotline.engineering.view.2'), '{}'); assert.equal(readKept('dotline.none'), null); assert.equal(all['touchstone.engineering.view.2'], had['touchstone.engineering.view.2']); } finally { Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: was }); }
});
test('the logo has one home, takes the colour of the page, and is the icon of every page', () => {
  for (const f of ['mark', 'mark-wide', 'word', 'lockup']) { const s = read(`studio/ui/brand/${f}.svg`); assert.match(s, /currentColor/); assert.doesNotMatch(s.replace('color: #fff', ''), /#[0-9a-f]{3}/i, `${f} has no colour of its own`); }
  for (const f of ['studio/index.html', 'studio/live/at/index.html', 'web/login/index.html', 'web/platform-admin/index.html', 'web/platform-admin/operator.html']) { const s = read(f); assert.match(s, /rel="icon" href="(\/studio\/)?ui\/brand\/mark\.svg"/, f); assert.match(s, /<title>dotline/, f); }
  assert.match(read('studio/ui/brand/mark.svg'), /prefers-color-scheme: dark/); assert.ok(Number(/\.dl-mark \{[^}]*width: (\d+)px/.exec(read('studio/ui/brand/brand.css'))[1]) >= 28);
});
