// Rules for the web pages that are easy to break without noticing.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';

const pages = (): { file: string; text: string }[] => {
  const dir = path.join(ROOT, 'web');
  const files = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, String(f)));
  return files.filter((f) => f.endsWith('.js') || f.endsWith('.html')).map((file) => ({ file: path.relative(ROOT, file), text: fs.readFileSync(file, 'utf8') }));
};

test('pages never put text in as HTML, so a customer message cannot become code', () => {
  for (const page of pages()) assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(page.text), page.file);
});

test('pages use no inline styles or scripts: the security policy would block them', () => {
  for (const page of pages()) {
    assert.ok(!/\bstyle: '(?!style\.css')/.test(page.text), `${page.file} has an inline style`);
    assert.ok(!/<script>(?!<\/script>)/.test(page.text) && !/ on[a-z]+="/.test(page.text), `${page.file} has inline script`);
  }
});

test('pages fill elements through fill(), which skips empty values, not replaceChildren', () => {
  for (const page of pages()) if (!page.file.endsWith('ui.js')) {
    assert.ok(!page.text.includes('.replaceChildren('), page.file);
    assert.doesNotMatch(page.text, /\.append\((?:(?!;\n)[\s\S])*: null\);/, `${page.file}: append() prints "null"`);
  }
});

