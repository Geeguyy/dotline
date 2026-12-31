// What must not outlive its page or its person.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';

test('whoever keeps something in the browser is known here, and no page changes the address behind the back of its reader', () => {
  const files = (fs.readdirSync(path.join(ROOT, 'web'), { recursive: true }) as string[]).filter((f) => f.endsWith('.js')), text = (f: string) => fs.readFileSync(path.join(ROOT, 'web', f), 'utf8');
  assert.deepEqual(files.filter((f) => /history\.(replace|push)State/.test(text(f))), []);
  // whoever keeps something in the browser under a name of its own must be known here, with why it may be shared
  const KNOWN = [/* Platform Admin, a page of its own: signed in or not, light or dark, the menu, and the team of a set beside its number; never a key (platformAdmin.test.ts) */ 'platform-admin/app.js', 'platform-admin/theme.js', /* the same mark of Platform Admin, set where the operator signs in: no name, no key */ 'login/parts.js'];
  assert.deepEqual(files.filter((f) => /\b(local|session)Storage\b/.test(text(f))).sort(), KNOWN.sort());
});
