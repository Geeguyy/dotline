// The companies, as files: one JSON for each, with its people, departments and rules. The sample ones come with the app (samples/_company/<id>.json); the place of private
// projects of this machine (config.privateProjectsDir) may bring its own in the same shape, in _company/ there. No company and no person is named in the code.
// What is in SQL is the truth: a file only makes what is not there yet (migrateUsers.ts seedCompanies, auth.ts ensureStarterAccounts), and never writes over a name.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Db } from './db.ts';
import type { Role } from './permissions.ts';

const SAMPLES = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'samples');
export const COMPANY_DIR = '_company';
/** the company that rows from before there were companies belong to (schema.sql and db.ts give them this id) */
export const FIRST_COMPANY = 'home';

/** somebody one can go in as. person: they are one of the made-up people below, and their name stands there · does: what they do, one line */
type FileAccount = { username: string; person?: string; name?: string; role: Role; does?: string };
export type Account = { username: string; displayName: string; role: Role; companyId: string | null; does: string; person: string | null };
export type CompanyFile = {
  id: string; name: string; about: string; order: number; own: boolean; // own: from the private place of this machine
  second: 'risk' | 'always'; // when a second person reads a version before it is turned on (releasePolicy.ts)
  accounts: Account[];
  deptOf: Record<string, string>; // username → the id of the department, for an account that is one of the people of the file
  lab?: true;                     // the test room of the owner (owner/lab.ts): nobody signs in to it from the sign-in page
  shown: Record<string, unknown>; // the rest: the made-up people, departments, rights and limits its pages show
};

const ROLES: Role[] = ['user', 'builder', 'admin'], words = (x: unknown): string => (typeof x === 'string' ? x.trim() : '');

function accountsIn(list: unknown, people: unknown, companyId: string | null, roles: Role[]): Account[] {
  return (Array.isArray(list) ? list as FileAccount[] : []).map((a) => {
    const name = words(a.name) || words((Array.isArray(people) ? people as { id: string; name: string }[] : []).find((p) => p.id === a.person)?.name);
    if (!/^[a-z0-9][a-z0-9-]{2,29}$/.test(words(a.username)) || !name || !roles.includes(a.role)) throw new Error(`บัญชี "${words(a.username)}" ต้องมี username ชื่อ และ role ที่ใช้ได้`);
    return { username: a.username, displayName: name, role: a.role, companyId, does: words(a.does), person: words(a.person) || null };
  });
}

const deptsIn = (accounts: unknown, people: unknown): Record<string, string> => Object.fromEntries((Array.isArray(accounts) ? accounts as (FileAccount & { dept?: string })[] : []).flatMap((a) => { const dept = a.dept ?? (Array.isArray(people) ? people as { id: string; dept?: string }[] : []).find((p) => p.id === a.person)?.dept; return dept ? [[a.username, dept]] : []; }));

/** said: what the file holds · called: the name of the file, which is the id */
export function readCompany(said: Record<string, any>, called: string, own: boolean): CompanyFile {
  const { id, name, about, order, accounts, rules, formatVersion: _, ...shown } = said;
  if (id !== called || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(id)) throw new Error('ช่อง id ต้องตรงกับชื่อไฟล์');
  if (!words(name)) throw new Error('ไม่มีชื่อบริษัท (ช่อง name)');
  return { id, name: words(name), about: words(about), order: Number.isFinite(order) ? order : 99, own, second: rules?.second === 'always' ? 'always' : 'risk', accounts: accountsIn(accounts, shown.people, id, ROLES), deptOf: deptsIn(accounts, shown.people), shown };
}

/** every company that has a file, the sample ones first. A file that cannot be used is left out and named in the window of the app; the others still open */
export function companyFiles(privateDir: string | null = null, samples = true): CompanyFile[] {
  const out: CompanyFile[] = [];
  for (const [place, own] of [[samples ? SAMPLES : null, false], [privateDir, true]] as const) {
    const dir = place && path.join(place, COMPANY_DIR);
    if (!dir || !fs.existsSync(dir)) continue;
    const here: CompanyFile[] = [];
    for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json') && !f.startsWith('.')).sort()) {
      try {
        const one = readCompany(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), path.basename(name, '.json'), own), taken = [...out, ...here];
        if (taken.some((c) => c.id === one.id)) throw new Error('มีบริษัทรหัสนี้แล้ว');
        const twice = one.accounts.find((a) => taken.some((c) => c.accounts.some((b) => b.username === a.username)));
        if (twice) throw new Error(`บัญชี "${twice.username}" เป็นของบริษัทอื่นแล้ว`);
        here.push(one);
      } catch (error) { console.error(`ไฟล์บริษัท ${path.join(dir, name)} ใช้ไม่ได้: ${(error as Error).message}`); }
    }
    out.push(...here.sort((a, b) => a.order - b.order));
  }
  return out;
}

/** the files of the companies there are: the file of one that was deleted (owner/companyDelete.ts) brings nobody back */
export const notDeleted = (db: Db, files: CompanyFile[]): CompanyFile[] => { const gone = new Set((db.prepare('SELECT id FROM companies WHERE deleted_at IS NOT NULL').all() as { id: string }[]).map((c) => c.id)); return files.filter((f) => !gone.has(f.id)); };

/** whoever runs the app and is in no company (samples/_app/app.json) */
export const appOwners = (): Account[] => accountsIn((JSON.parse(fs.readFileSync(path.join(SAMPLES, '_app', 'app.json'), 'utf8')) as { accounts?: unknown }).accounts, [], null, ['owner']);
