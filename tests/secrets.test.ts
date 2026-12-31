// The repo must hold nothing from the private video project, and no path of this Mac.
// It scans every file git would keep, and every version of every file since this app came to the repo.
// The words are stored encoded, so this file itself does not contain them.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { hasGit, keptFiles } from '../scripts/release.ts';
import { ROOT } from '../server/config.ts';

const ENCODED = ['Q0NN', 'Q2FsbGNlbnRlcg==', '4Lie4Li14LmI4LmA4Lih4Lii4LmM', '4LiZ4LmJ4Lit4LiH4LiZ4Li04Lin', '4LiZ4LmJ4Lit4LiH4Liq4LmJ4Lih', '4LiE4Li44LiT4LiV4LmJ4LiZ', 'L1VzZXJzLw=='];
const WORDS = ENCODED.map((w) => Buffer.from(w, 'base64').toString('utf8'));

const git = (...args: string[]): string => execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });

const hits = (text: string): string[] => WORDS.filter((w) => text.toLowerCase().includes(w.toLowerCase()));

// A picture made of dots cannot be read by a scan, so the app has none: what it shows is drawn by code or is an svg, which is text.
// The pictures of README.md lie in assets/ and nowhere else; no scan reads them, so a person looks at each before it comes in.
// (The history below may name old ones; three random bytes can spell a short word by chance, so git shows only their names.)
const PICTURE = /\.(jpe?g|png|gif|webp|avif|bmp|tiff?|heic|ico|pdf|mp4|mov|webm)$/i;

test('no file that git keeps or would keep holds a private word or a Mac path', () => {
  const files = keptFiles(); // in an exported folder without git: every file of the folder
  assert.ok(files.length > 10);
  const found = [];
  for (const file of files) {
    const full = path.join(ROOT, file);
    if (!fs.existsSync(full)) continue;
    if (PICTURE.test(file)) { assert.ok(file.startsWith('assets/'), `${file}: no picture or clip outside assets/, no scan can read it`); continue; }
    const content = fs.readFileSync(full).toString('utf8');
    const words = [...hits(file), ...hits(content)];
    if (words.length) found.push(`${file}: ${words.join(', ')}`);
  }
  assert.deepEqual(found, []);
});

test('no commit of this app ever held one, in its files or its message', { skip: hasGit() ? false : 'not a checkout of git: there are no commits here to read. The files themselves are read above' }, () => {
  // the repo had another app before: what is scanned begins with the commit that brought this one, on every branch that has it. Only what a commit adds: taking the old app away names its files
  const came = git('log', '--all', '--format=%H', '--diff-filter=A', '--reverse', '--', 'server').split('\n')[0];
  if (!came) return; // no commit yet
  const refs = ['HEAD', ...git('for-each-ref', '--contains', came, '--format=%(refname)').split('\n').filter((r) => r && !r.startsWith('refs/stash'))], range = [...refs, '--not', `${came}^@`];
  const messages = git('log', ...range, '--format=%an %ae%n%B');
  // binary files show as "Binary files a/x and b/x differ": their names are still in the output
  const added = git('log', ...range, '-p', '--no-renames', '--format=').split('\n').filter((l) => l.startsWith('+') || (l.startsWith('Binary files') && !l.endsWith('/dev/null differ'))).join('\n');
  assert.ok(added.length > 1000, 'something was scanned');
  assert.deepEqual([...hits(messages), ...hits(added)], []);
});

test('the words really are the ones meant (the scan is not empty)', () => {
  assert.equal(WORDS.length, 7);
  assert.ok(WORDS.every((w) => w.length >= 3));
});
