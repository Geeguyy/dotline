// The addresses M4 brings: many rows at once, tools and their tries, agents, systems of the company, work by the clock, pictures drawn again, and files that leave as one.
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { pickProject } from '../access.ts';
import type { User } from '../auth.ts';
import * as batch from '../batch.ts';
import { inCompany } from '../companyScope.ts';
import * as systems from '../connectors/connectors.ts';
import type { AppContext, Context } from '../context.ts';
import { askDrawn } from '../jobDecide.ts';
import type { Route } from '../routes.ts';
import { decoded, Refusal } from '../util.ts';
import * as toolPage from '../toolPage.ts';
import { can } from '../permissions.ts';
import { TYPES } from '../uploads.ts';
import { setFile, setPage } from '../local/set.ts';
import { sendMyUpload } from './m4-files.ts';
import { triesDir } from '../made/step.ts';

const here = { latestOnly: true } as const, all = { company: true, latestOnly: true } as const;
export const M4_ROUTES: Route[] = [
  { method: 'POST', path: '/api/jobs/:id/drawn', ofJob: true, ...here, needs: 'job.readOwn', handle: (c, r) => askDrawn(c, r.user, r.params.id, r.body) },
  { method: 'GET', path: '/api/jobs/:id/set', ofJob: true, ...here, whilePaused: true, needs: 'job.readOwn', handle: (c, r) => setPage(c, r.user, r.params.id) },
  // ----- tools, agents, the clock: whoever builds the workflow -----
  // ----- the admin: systems of the company -----
  { method: 'GET', path: '/api/admin/systems', ...all, needs: 'project.manage', handle: (c) => systems.systemsPage(c) },
  { method: 'POST', path: '/api/admin/systems', ...all, needs: 'project.manage', handle: (c, r) => systems.saveSystem(c, r.user, r.body) },
  { method: 'POST', path: '/api/admin/systems/:code/test', ...all, needs: 'project.manage', handle: (c, r) => systems.testSystem(c, r.user, r.params.code, r.body) },
];
export const M4_OWNER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/owner/hosts', latestOnly: true, needs: 'local.allow', handle: (c) => systems.hostsPage(c) },
  { method: 'POST', path: '/api/owner/hosts', latestOnly: true, needs: 'local.allow', handle: (c, r) => systems.allowHost(c, r.user, r.body) },
];

/** GET /api/take/batch/<project>/<id> · /api/take/set/<project>/<job> · /api/take/upload/<id>: files that are made when they are asked for, so they are not JSON (app.ts) */
export function sendTaken(context: AppContext, user: User, url: URL, res: http.ServerResponse, headers: Record<string, string>): void {
  const [sort = '', one = '', id = '', ...rest] = url.pathname.slice('/api/take/'.length).split('/').map(decoded);
  if (user.role === 'owner' || rest.length) throw new Refusal('ไม่พบไฟล์นี้', 404);
  if (sort === 'upload') return sendMyUpload(context, user, one, res, headers);
  const { triedPath } = toolPage, project = pickProject(context.db, user, context.projects(), one), scoped: Context = { ...context, project };
  if (sort === 'made-try') { // a file a made tool gave in a try of this project (made/step.ts): played or saved by those who may try it; it goes away after a day
    const name = path.basename(url.searchParams.get('file') ?? ''), at = can(project.role, 'try.run') && id.startsWith(`${project.id}~`) && /^[\w.~-]+$/.test(id) && name && !name.startsWith('.') ? path.join(triesDir(context.config, id), name) : '';
    if (!at || !fs.lstatSync(at, { throwIfNoEntry: false })?.isFile()) throw new Refusal('ไม่พบไฟล์นี้ ไฟล์จากการลองอยู่ได้หนึ่งวัน', 404);
    const type = TYPES[path.extname(name).slice(1).toLowerCase()]?.type, inline = /^(video|audio|image)\//.test(type ?? '') && url.searchParams.get('save') === null;
    res.writeHead(200, { 'Content-Type': type ?? 'application/octet-stream', 'Cache-Control': 'no-store', ...headers, ...(inline ? {} : { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name.replace(/^[a-z0-9-]+-[a-z0-9_]+-/, ''))}` }) });
    return void fs.createReadStream(at).pipe(res);
  }
  if (sort === 'try') { // what a try of a script left: for those who build the project
    const row = can(project.role, 'workflow.edit') ? context.db.prepare('SELECT files FROM tool_tries WHERE id = ? AND project = ?').get(Number(id) || 0, project.id) as { files: string | null } | undefined : undefined, name = row?.files ? (JSON.parse(row.files) as { name: string }[])[0]?.name : null, at = triedPath(context, Number(id) || 0);
    if (!name || !fs.existsSync(at)) throw new Refusal('ไม่พบไฟล์นี้', 404);
    const type = TYPES[path.extname(name).slice(1).toLowerCase()]?.type;
    res.writeHead(200, { 'Content-Type': type ?? 'application/octet-stream', 'Cache-Control': 'no-store', ...headers, ...(type ? {} : { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(name)}` }) });
    return void fs.createReadStream(at).pipe(res);
  }
  const file = inCompany(user.companyId as string, () => { if (sort === 'batch') return batch.batchFile(scoped, { ...user, role: project.role }, id); if (sort === 'set') return setFile(scoped, { ...user, role: project.role }, id); throw new Refusal('ไม่พบไฟล์นี้', 404); });
  res.writeHead(200, { 'Content-Type': file.type, 'Content-Length': String(file.bytes.length), 'Cache-Control': 'no-store', ...headers, 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(file.name)}` });
  res.end(file.bytes);
}
