// The code of the app names no project: every project is a folder of its own. What still does, from before, stands in
// tests/fakes/core-names-left.json with how often. A number there may only go down, and no file may be added; done is when only server/db.ts is left
// (an old migration of the data). After taking some away: node tests/coreNoProject.test.ts --write
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { listSamples } from '../server/samples.ts';

const LEFT = path.join(ROOT, 'tests', 'fakes', 'core-names-left.json');
// a sample by its id, the banner that lived in the browser, and a sort of project ("kind" of a thing, a skill or a tool, is no such name; m: a picture or a clip of a box of the map)
const NAMES = new RegExp(`(?<![\\w-])(?:${[...listSamples().map((s) => s.id), 'sample-banner'].join('|')})(?![\\w-])`, 'g');
const SORTS = /(?<!\bm\.)\bkind(?:Of\([^)]*\)|\))?\s*(?:===|!==|:)\s*'(?:banner|video|reply|own)'|\bkind \?\? 'reply'/g;

function count(): Record<string, number> {
  const files = ['server', 'web'].flatMap((dir) => fs.readdirSync(path.join(ROOT, dir), { recursive: true, encoding: 'utf8' }).filter((f) => /\.(ts|js|css|html|sql)$/.test(f)).map((f) => path.join(dir, f))).sort();
  return Object.fromEntries(files.flatMap((f) => { const text = fs.readFileSync(path.join(ROOT, f), 'utf8'), n = [NAMES, SORTS].reduce((sum, r) => sum + (text.match(r)?.length ?? 0), 0); return n ? [[f, n]] : []; }));
}

if (process.argv.includes('--write')) {
  const now = count(), was = JSON.parse(fs.existsSync(LEFT) ? fs.readFileSync(LEFT, 'utf8') : 'null') as Record<string, number> | null;
  const more = was ? Object.keys(now).filter((f) => now[f] > (was[f] ?? 0)) : [];
  if (more.length) throw new Error(`more than before, not written: ${more.join(', ')}`);
  fs.writeFileSync(LEFT, `${JSON.stringify(now, null, 2)}\n`);
} else test('the code names no project, but for what was left and only gets less', (t) => {
  const now = count(), left = JSON.parse(fs.readFileSync(LEFT, 'utf8')) as Record<string, number>;
  t.diagnostic(`${Object.values(now).reduce((a, b) => a + b, 0)} names in ${Object.keys(now).length} files`);
  assert.deepEqual(Object.keys(now).filter((f) => now[f] > (left[f] ?? 0)).map((f) => `${f}: ${now[f]}, was ${left[f] ?? 0}`), [], 'a project in the code: read it from its folder');
  assert.deepEqual(Object.keys(left).filter((f) => left[f] > (now[f] ?? 0)), [], 'there are fewer now: write it down with node tests/coreNoProject.test.ts --write');
});
