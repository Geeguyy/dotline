// The addresses M2 brings: a job on the machine, its files, the sessions of a project, and for the owner of the app the scripts and the lane. Files go in and out as they are, so those two are not JSON (sendJobFile, takeUpload; app.ts).
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { enter } from '../atWork.ts';
import { companyContext, isPaused, mustBeOpen, pickProject } from '../access.ts';
import { jobToRead } from '../readers.ts';
import type { User } from '../auth.ts';
import type { AppContext, Context } from '../context.ts';
import { getJobFor } from '../jobs.ts';
import { askAgain, decideList } from '../jobDecide.ts';
import { outputPath } from '../outputs.ts';
import type { Route } from '../routes.ts';
import { can } from '../permissions.ts';
import { getLive, getVersion, VERSION_OF_JOB } from '../versions.ts';
import { dropUpload, nameOfUpload, TYPES, uploadFor, uploadPath, uploadsOf, receive, type Accept } from '../uploads.ts';
import { record } from '../audit.ts';
import { CASE_FILES, keepCaseFile, MOST_CASE_FILE } from '../caseFiles.ts';
import { inTransaction } from '../db.ts';
import { draftOf } from '../publish.ts';
import { decoded, Refusal } from '../util.ts';
import { approve, endApproval, scriptFile, scriptsPage, scriptText } from '../local/approve.ts';
import { freshen, NOT_READY, scriptsOf } from '../local/ready.ts';
import { openRun } from '../workflow.ts';
import { goOnJob, stopJob, stoppedByPerson } from '../local/person.ts';
import { whyStays } from '../local/set.ts';
import { machineOf } from '../local/view.ts';

/** whoever sent the job, or one who builds the project */
function theirs(context: Context, user: User, id: string) {
  const job = getJobFor(context, user, id);
  if (job.created_by !== user.id && !can(user.role, 'job.retry')) throw new Refusal('ทำได้เฉพาะงานของคุณเอง', 403);
  mustBeOpen(context);
  return job;
}
function goOn(context: Context, user: User, id: string) {
  const job = theirs(context, user, id);
  if (!can(user.role, 'job.retry') && !stoppedByPerson(context, id)) throw new Refusal('งานนี้ทีมที่ดูแลเป็นคนให้ทำต่อ', 403);
  if (job.state !== 'held') throw new Refusal('งานนี้ไม่ได้หยุดอยู่', 409);
  const run = openRun(context.db, id), waits = run?.wait === 'task' ? scriptsOf(context, context.project, run.version)?.waits ?? [] : [];
  if (waits.length) throw new Refusal(can(user.role, 'job.readAll') ? `ยังทำต่อไม่ได้: ${waits.join(' · ')}` : `${NOT_READY} งานยังอยู่ ถามทีมที่ดูแลแอป`, 409); // it would only be set aside again
  goOnJob(context, user.id, id);
  return machineOf(context, user, id);
}

export const M2_ROUTES: Route[] = [
  { method: 'GET', path: '/api/jobs/:id/machine', ofJob: true, latestOnly: true, whilePaused: true, needs: 'job.readOwn', handle: (c, r) => machineOf(c, r.user, r.params.id) },
  { method: 'POST', path: '/api/jobs/:id/stop', latestOnly: true, needs: 'job.readOwn', handle: (c, r) => { theirs(c, r.user, r.params.id); stopJob(c, r.user.id, r.params.id); return machineOf(c, r.user, r.params.id); } },
  { method: 'POST', path: '/api/jobs/:id/go-on', latestOnly: true, needs: 'job.readOwn', handle: async (c, r) => { await freshen(c); return goOn(c, r.user, r.params.id); } },
  { method: 'POST', path: '/api/jobs/:id/again', ofJob: true, latestOnly: true, needs: 'job.readOwn', handle: async (c, r) => { await freshen(c); return askAgain(c, r.user, r.params.id, r.body); } },
  { method: 'POST', path: '/api/jobs/:id/list', ofJob: true, latestOnly: true, needs: 'job.readOwn', handle: (c, r) => decideList(c, r.user, r.params.id, r.body) },
];
export const M2_OWNER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/owner/scripts', latestOnly: true, needs: 'local.allow', handle: (c) => scriptsPage(c) },
  { method: 'GET', path: '/api/owner/script-files/:project/:name', latestOnly: true, needs: 'local.allow', handle: (c, r) => scriptFile(c, r.params.project, r.params.name) },
  { method: 'GET', path: '/api/owner/scripts/:project/:id', latestOnly: true, needs: 'local.allow', handle: (c, r) => scriptText(c, r.params.project, r.params.id) },
  { method: 'POST', path: '/api/owner/scripts/:project/:id/allow', latestOnly: true, needs: 'local.allow', handle: (c, r) => approve(c, r.user, r.params.project, r.params.id, String(r.body.sha ?? '')) },
  { method: 'POST', path: '/api/owner/scripts/:project/:id/end', latestOnly: true, needs: 'local.allow', handle: (c, r) => endApproval(c, r.params.project, r.params.id) },
];

// ---------- files ----------

const MORE: Record<string, string> = { txt: 'text/plain; charset=utf-8', json: 'application/json; charset=utf-8' };
/** GET /api/job-files/<job>/<name> · one the machine made, or by its id one that was given. ?save: as a download, under a name that carries the mark of the job */
export function sendJobFile(context: AppContext, user: User, url: URL, req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>): void {
  const [id = '', name = '', ...rest] = url.pathname.slice('/api/job-files/'.length).split('/').map(decoded), found = context.db.prepare('SELECT project, trial, mark FROM jobs WHERE id = ?').get(id) as { project: string; trial: number; mark: string | null } | undefined;
  if (!found || rest.length || user.role === 'owner') throw new Refusal('ไม่พบไฟล์นี้', 404);
  const project = (found.trial ? null : jobToRead(companyContext(context, user), user, id)) ?? pickProject(context.db, user, context.projects(), found.project), role = isPaused(context.db, project.id) && user.role !== 'admin' ? 'user' : project.role;
  getJobFor({ ...context, project, ...(found.trial ? { trial: true as const } : {}) }, { ...user, role }, id);
  const given = uploadsOf(context.db, id).find((u) => u.id === name), file = given ? uploadPath(context.config, given.id) : outputPath(context.config, id, name), shown = given?.name ?? name, ext = path.extname(shown).slice(1).toLowerCase();
  const stays = given ? null : whyStays(context, id, name, !url.searchParams.has('save')); // a picture of a set leaves only when its rules hold and a person has passed it
  if (stays) throw new Refusal(stays, 409);
  const { size } = fs.statSync(file), range = String(req.headers.range ?? '').match(/^bytes=(\d*)-(\d*)$/);
  const mark = found.mark && !given ? `${found.mark.replace(/[^\p{L}\p{M}\p{N} -]/gu, '').trim().slice(0, 60)} - ` : '';
  // nosniff stands in headers; what is no picture, sound, clip or plain text is only ever saved, never opened as a page
  const type = TYPES[ext]?.type ?? MORE[ext], save = url.searchParams.has('save') || !type;
  const common = { 'Content-Type': type ?? 'application/octet-stream', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', ...headers, ...(save ? { 'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(mark + shown)}` } : {}) };
  if (range && (range[1] || range[2])) {
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2])), end = Math.min(range[1] && range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end) { res.writeHead(416, { ...common, 'Content-Range': `bytes */${size}` }); res.end(); return; }
    res.writeHead(206, { ...common, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) });
    pipe(file, res, { start, end });
    return;
  }
  res.writeHead(200, { ...common, 'Content-Length': String(size) });
  pipe(file, res);
}
/** whoever closes the page in the middle of a clip leaves no open file behind */
function pipe(file: string, res: http.ServerResponse, part: { start: number; end: number } | undefined = undefined): void {
  const from = fs.createReadStream(file, part);
  from.once('error', () => res.destroy());
  res.once('close', () => from.destroy());
  from.pipe(res);
}

/** POST /api/uploads?project=&field=&name= · the bytes themselves. Only for a field of the form that takes a file, of an app this person may send work to */
export async function takeUpload(context: AppContext, user: User, url: URL, req: http.IncomingMessage): Promise<object> {
  const project = pickProject(context.db, user, context.projects(), url.searchParams.get('project') ?? ''), done = enter(context.db, [project.id], '/api/uploads');
  try { return await takeOne(context, user, project, url, req); } finally { done(); }
}
async function takeOne(context: AppContext, user: User, project: ReturnType<typeof pickProject>, url: URL, req: http.IncomingMessage): Promise<object> {
  const q = (n: string) => url.searchParams.get(n) ?? '';
  if (user.role === 'owner' || !can(user.role, 'job.create')) throw new Refusal('ไม่พบคำสั่งนี้', 404);
  mustBeOpen({ ...context, project });
  const ofJob = q('job') ? (context.db.prepare(`SELECT ${VERSION_OF_JOB} AS version FROM jobs WHERE id = ? AND project = ? AND created_by = ?`).get(q('job'), project.id, user.id) as { version: string | null } | undefined)?.version : null, live = ofJob ?? getLive(context.db, project.workflowDir).version, trial = q('version') && can(project.role, 'try.run') ? q('version') : '', forCase = q('for') === 'case', scoped: Context = { ...context, project };
  if (forCase && !can(project.role, 'workflow.edit')) throw new Refusal('เคสทดสอบแก้ได้เฉพาะคนที่สร้าง workflow นี้', 403);
  const field = (forCase || trial === 'draft' ? draftOf(scoped).version.form?.fields : trial || live ? getVersion(project.workflowDir, trial || live).form?.fields : undefined)?.find((f) => f.id === q('field')) as { id: string; kind: string; accept?: Accept } | undefined;
  if (field?.kind !== 'file' || !field.accept) throw new Refusal('ฟอร์มนี้ไม่มีช่องสำหรับไฟล์นี้', 404);
  const got = await receive(context as Context, { project: project.id, user: user.id, field: field.id, name: q('name'), accept: field.accept, ...(forCase ? { most: MOST_CASE_FILE } : {}) }, req);
  if (!forCase) return got;
  // of a test case: it goes into the folder of the project, beside the case that names it, and is no upload any more
  const { sha256 } = uploadFor(context.db, { project: project.id, user: user.id, field: field.id }, got.id), name = nameOfUpload(context.db, { project: project.id, user: user.id, field: field.id }, got.id) ?? got.name, id = keepCaseFile(project, uploadPath(context.config, got.id), sha256, got.kind);
  inTransaction(context.db, () => { dropUpload(context, got.id); record(context.db, user, 'file.write', `${project.id}/${CASE_FILES}/${id}`, { project: project.name, path: `${CASE_FILES}/${id}`, what: 'ไฟล์ของเคสทดสอบ' }); });
  return { id, name, kind: got.kind, bytes: got.bytes };
}
