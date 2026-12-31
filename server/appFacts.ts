// What this copy of the app knows about itself, for the owner: its version, the code it runs, the programs under it, its database.
// Facts, not health: nothing is measured or watched here, and nothing of a company, a person or this machine's folders is in the answer.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ROOT } from './config.ts';

const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as { version: string };

/** the commit the app was started from, asked as it starts: a later commit does not change what is running. Null when there is no git here, never a guess */
function startedFrom(): { commit: string; at: string } | null {
  try {
    const [commit, at] = execFileSync('git', ['log', '-1', '--format=%h %cI'], { cwd: ROOT, encoding: 'utf8', timeout: 3000, stdio: ['ignore', 'pipe', 'ignore'] }).trim().split(' ');
    return commit && at ? { commit, at } : null;
  } catch {
    return null;
  }
}
const code = startedFrom();
/** what a mark or a report says it was seen on: 0.1.0 (abc1234) */
export const appVersion = (): string => `${version}${code ? ` (${code.commit})` : ''}`;
