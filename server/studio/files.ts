// Engineering as this app serves it at /studio/. The pages are the ones of the interactive preview (studio/server.mjs serves those with made-up data); what differs live lies in studio/live/at/ under the same name and is served in its place.
// The made-up data itself is never served: a page that still asked for it would fail to open, and not show a sample as real.
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from '../config.ts';

const DIR = path.join(ROOT, 'studio'), LIVE = path.join(DIR, 'live', 'at'), KINDS = ['.html', '.js', '.css', '.svg'];
const isFile = (f: string): boolean => fs.existsSync(f) && fs.statSync(f).isFile();
/** the file of an address under /studio/, or null: there is none for the live app */
export function studioFile(address: string): string | null {
  const name = path.posix.normalize(address === '' ? 'index.html' : address);
  if (name.startsWith('..') || path.posix.isAbsolute(name) || name.split('/').some((x) => x.startsWith('.')) || !KINDS.includes(path.extname(name)) || /(^|\/)test\//.test(name) || name.startsWith('live/at/')) return null;
  const live = path.join(LIVE, name), file = path.join(DIR, name);
  if (isFile(live)) return live;
  if (/(^|\/)fixtures(\/|\.js$)/.test(name) && name !== 'fixtures/nodeTypes.js') return null;
  return isFile(file) ? file : null;
}
