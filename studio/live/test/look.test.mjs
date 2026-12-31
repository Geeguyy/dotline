// Two things the styles of live must keep: a form of Testing is no wider than a phone, and a finding has the preview's colour.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (f) => fs.readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const app = read('../../app.css'), live = read('../live.css'), rules = (css) => [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ on: m[1].split(',').map((s) => s.trim()), says: m[2] }));
const last = (css, on, what) => rules(css).filter((r) => r.on.includes(on)).map((r) => new RegExp(`(?:^|;)\\s*${what}\\s*:\\s*([^;]+)`).exec(r.says)?.[1].trim()).filter(Boolean).at(-1);
test('a status line in a form of Testing goes on to the next line: as one line it made the form 502 px wide on a phone of 390', () => {
  assert.equal(last(app, '.st', 'white-space'), 'nowrap', 'the reason for the rule'); assert.equal(last(live, '.tst-form .st', 'white-space'), 'normal');
  const page = fs.readFileSync(new URL('../../testing/runs.js', import.meta.url), 'utf8'); assert.match(page, /tst-form/); assert.match(page, /class: 'st block' \}[^\n]*xt\.no\.files/, 'the line stands in that form');
});
test('live makes what is unfinished grey and colours nothing itself; what blocks after a check is as red as in the preview', () => {
  const own = rules(live).flatMap((r) => r.on).filter((s) => /block|\.lack|\.flag|\.bad/.test(s)); assert.ok(own.length); for (const s of own) assert.match(s, /\[data-state="blocked"\]|\.calm|\.owes|\.lack\b/, s); assert.equal(last(live, '.wst.lack', 'color'), 'var(--ink-3)');
  for (const s of ['.st.block', '.say.hot', '.vnode .flag', '.wf-design.bad', '.wst.block']) assert.equal(last(app, s, 'color'), 'var(--bad)', s);
});

test('every state a step can show on the canvas has its words', () => {
  const words = ['words.js', 'live/words.js'].map((f) => fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8')).join('\n'), kinds = new Set(['workflow/validate.js', 'live/check.js'].flatMap((f) => [...fs.readFileSync(new URL(`../../${f}`, import.meta.url), 'utf8').matchAll(/item\('(\w+)', (?!null)/g)].map((m) => m[1])));
  assert.ok(kinds.size > 10); for (const k of kinds) assert.ok(words.includes(`'wf.st.${k}'`), k);
});
