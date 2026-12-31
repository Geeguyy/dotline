// Every address of the server has somebody of today who calls it: a page (studio/, web/), or the short written list below. An address of neither kind is left over: it goes, or the list says why it stays.
// A page is taken to call an address when it writes it, whatever the method: a page that reads /api/x also covers a POST to it. The MCP door has its own way in (/api/mcp/, app.ts) and the Lab calls none of ours.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { OWNER_ROUTES, ROUTES } from '../server/routes.ts';
import { ROOT } from '../server/config.ts';

const LATER = 'not looked at yet: left from the older app, tests drive work of today through it';
/** the start of an address, and why it stays without a page. Each line covers what begins with it */
const KEPT: Record<string, string> = {
  '/api/jobs': LATER, '/api/workflows/': LATER, '/api/evals': LATER, '/api/versions': LATER, '/api/reviews': LATER, '/api/admin/reviews': LATER, '/api/draft': LATER, '/api/release-policy': LATER, '/api/ai/options': LATER,
  '/api/deleted': LATER, '/api/projects/:project/remove': LATER, '/api/project-files/': LATER, '/api/notes/find': LATER, '/api/studio/canvas': LATER, '/api/made': LATER,
  '/api/admin/people': 'the only door by which a role changes, an account is closed and a password is given anew: checks of roles and sign-in',
  '/api/admin/projects': 'the only door by which who belongs to a project changes and a project is paused: checks of company separation',
  '/api/admin/access': 'who may use an app, on its page or in their own AI: checks of access', '/api/admin/log': 'the record of what admins did, in words: the checks read it here',
  '/api/admin/usage': 'the limits on use of AI: checks that they hold', '/api/ai/settings': 'which AIs a company allows: checks that nothing else is asked',
  '/api/mcp-keys': 'keys of the MCP door, made and closed: checks of the door', '/api/my/mcp': 'a person\'s own keys of the MCP door: checks of the door',
  '/api/admin/systems': 'systems of the company and their keys: checks that a key is never shown', '/api/owner/hosts': 'which machine inside the network may be asked: check of that wall', '/api/owner/scripts': 'yes or no to a script of a project: check that none runs without it', '/api/owner/script-files/': 'the script as it is before the yes',
  '/api/notes/stand': 'a yes to a note taken back: Engineering reads it as lacking', '/api/project-skills/stand': 'a yes to a skill taken back: Engineering reads it as lacking', '/api/evals/important': 'the cases that must pass before a version is used: check of that gate',
  '/api/owner/companies': 'a company rests, is opened again or deleted: protects and removes data', '/api/owner/exports/': 'the data of a company before it is deleted', '/api/owner/backups': 'copies of the data, and putting one back',
  '/api/app-agents': 'which version of the app\'s agents a company runs: checks of the agents', '/api/admin/app-agents': 'the same, by the admin', '/api/owner/agents': 'the app\'s agents: tried, taken in from the Lab, measured and stopped: checks of the agents',
};

const code = (dir: string): string[] => fs.readdirSync(path.join(ROOT, dir), { recursive: true, withFileTypes: true }).filter((e) => e.isFile() && /\.(js|mjs)$/.test(e.name) && !/\.test\./.test(e.name) && !/[\\/]tests?([\\/]|$)/.test(e.parentPath.slice(ROOT.length))).map((e) => fs.readFileSync(path.join(e.parentPath, e.name), 'utf8'));
/** an address a file keeps under a name is written out where the name is used */
const named = (text: string): string => [...text.matchAll(/(\w+) = '(\/api\/[^']+)'/g)].reduce((all, [, name, address]) => all.replaceAll(`\${${name}}`, address), text);
/** the addresses the pages write, each as a pattern: what is put in while it runs may be anything */
const called = [...new Set([...code('studio'), ...code('web')].map(named).flatMap((text) => [...text.matchAll(/['"`](\/api\/(?:[^'"`$\n]|\$\{(?:[^{}]|\{[^{}]*\})*\})*)/g)].map((m) => m[1].replace(/\$\{(?:[^{}]|\{[^{}]*\})*\}/g, '\u0001').split('?')[0])))]
  .filter((a) => a.length > 5 && !a.startsWith('/api/\u0001')).map((a) => new RegExp(`^${a.split('\u0001').map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.*')}${/[/\u0001]$/.test(a) ? '.*' : ''}$`));
const ofAPage = (address: string): boolean => called.some((a) => a.test(address.replace(/:\w+/g, 'x1')));

test('an address of the server is called by a page of today, or stands on the written list with its reason', () => {
  assert.ok(called.length > 50, 'the pages were read');
  const without = [...new Set([...ROUTES, ...OWNER_ROUTES].map((r) => r.path))].filter((p) => !ofAPage(p)), covers = (p: string) => Object.keys(KEPT).filter((k) => p.startsWith(k));
  assert.deepEqual(without.filter((p) => !covers(p).length), [], 'left over: nobody calls it, and nobody wrote why it stays');
  assert.deepEqual(Object.keys(KEPT).filter((k) => !without.some((p) => p.startsWith(k))), [], 'on the list, and no such address is without a page');
});
