// The HTTP server: login, then the route table, then the web pages. Listens on 127.0.0.1 only.
import { forgetTries } from './appAgents/playground.ts';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { emergenciesOf } from './audit.ts';
import * as auth from './auth.ts';
import { LATEST_PORT, ROOT, loadConfig, type Config } from './config.ts';
import type { AppContext, Context } from './context.ts';
import { closeOpenHolds } from './apiMoney.ts';
import { following, newFollow } from './follow.ts';
import { writeLine } from './logs.ts';
import { handOver, jobToRead } from './readers.ts';
import { dbFileIn, openDb } from './db.ts';
import { pretendPrograms } from './appAgents/trace.ts';
import { companyName, whyNotOpen } from './front.ts';
import { createLlm, forRecordings } from './llm.ts';
import { guardOf } from './aiSettings.ts';
import { archivedOf, notArchived, actionsIn, companyActionsIn, companyContext, isPaused, meet, ownerIdOf, PAUSED, pausedProjects, MENDS, pickProject, seedProjects, visibleProjects } from './access.ts';
import { companyFiles, notDeleted } from './companies.ts';
import { inCompany } from './companyScope.ts';
import { can, OWNS, ROLE_NAMES, type Role } from './permissions.ts';
import { requireWorkflow, scanProjects } from './project.ts';
import { sendMediaFile } from './projectFiles.ts';
import { hasOf, MOST_BYTES } from './projectParts.ts';
import { createLane } from './local/lane.ts';
import type { Project } from './project.ts';
import { getLive } from './versions.ts';
import { createQueue, recoverInterrupted } from './queue.ts';
import { mcpRequest } from './mcpTools.ts';
import { addressOf, keepFailure } from './ownerLoad.ts';
import { isRestoring } from './owner/backup.ts';
import { rests, RESTS } from './owner/companies.ts';
import { knowLab } from './owner/lab.ts';
import { noteStart } from './owner/log.ts';
import { labProjects } from './owner/labAi.ts';
import { reallyBy } from './owner/shoes.ts';
import { matchRoute, OWNER_ROUTES } from './routes.ts';
import { sendJobFile, takeUpload } from './routes/m2-local.ts';
import { useSlot } from './capability/slots.ts';
import { seedDepartments } from './departments.ts';
// ----- M4 -----
import { withOperatorAi } from './ai/operator.ts';
import { switchSide } from './operator.ts';
import { checkSecret, doSetup, isGated, laySecret, setupOpen } from './setup.ts';
import { clearTries, countTry, mayTry } from './tries.ts';
import { studioFile } from './studio/files.ts';
import { withCompanyAi } from './companyAi.ts';
import { sendTaken } from './routes/m4-work.ts';
import { mendHalf } from './projectStore.ts';
import { enter } from './atWork.ts';
import { finishDeletes } from './projectDelete.ts';
import { aboutProjects } from './companyWrites.ts';
import { decoded, Refusal } from './util.ts';

const WEB_DIR = path.join(ROOT, 'web');
// a browser keeps one cookie per name for 127.0.0.1, whatever the port: the latest app has its own name, so the two do not sign each other out
// and a copy on a port of its own has a name of its own: two copies side by side are two sign-ins
const cookieOf = (config: Config): string => (!config.latest ? 'ws_session' : [0, LATEST_PORT].includes(config.port) ? 'ws_session_latest' : `ws_session_latest_${config.port}`);
const MAX_BODY = 64 * 1024;
const ROWS_BODY = 4 * 1024 * 1024; // a table of rows for one app (batch.ts), and one of a company system
const MCP_BODY = 512 * 1024; // an answer may be 256 KB (capability/turn.ts); one a little larger is still read, so that its refusal has a row
const AGENT_BODY = 1024 * 1024; // one agent from the lab, as one file (appAgents/inbox.ts)
// a brief with a whole skill (architect/skill.ts MOST: 20,000 + 100,000 characters): a Thai character is 3 bytes in UTF-8, a quote or line break of JSON 2, so 1 MB carries the most a skill may be with room to spare
const SKILL_BODY = 1024 * 1024;
const FILE_BODY = MOST_BYTES + 32 * 1024; // one whole file of a project, and the words around it

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const SECURITY_HEADERS = {
  'Content-Security-Policy': "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
};

export function createContext(config: Config): AppContext {
  const files = companyFiles(config.privateProjectsDir, !config.setup), db = openDb(dbFileIn(config.dataDir), files), companies = notDeleted(db, files); if (config.pretendAi) pretendPrograms(db);
  if (config.latest) finishDeletes(config, db); // before a folder is looked for: what a stop cut off is there whole, or gone (projectDelete.ts)
  closeOpenHolds(db); // API calls cut off by the last stop keep the money held for them
  // projects in the repo, and (this machine only) projects kept outside it, from local/config.json privateProjectsDir
  const dirs = [config.projectsDir, config.privateProjectsDir, config.latest ? labProjects(config) : null].filter((d): d is string => Boolean(d));
  let context: AppContext;
  const queue = createQueue(() => context);
  const now = () => (config.latest ? meet(db, scanProjects(dirs, [config.projectsDir, labProjects(config)])) : scanProjects(dirs));
  context = { config, db, companies, projects: () => now().projects, leftOut: () => now().leftOut, llm: createLlm(config, guardOf(db, config)), queue, lane: createLane(() => context) };
  if (config.latest) knowLab(context);
  return context;
}

/**
 * The port is taken first. Only when this copy owns it does it touch the jobs (put back what an earlier stop
 * left running) and start the worker: a second copy started by mistake fails before changing anything.
 */
export function startApp(overrides: Partial<Config> = {}): Promise<{ server: http.Server; context: AppContext; url: string; createdAccounts: boolean }> {
  const config = loadConfig(overrides);
  let context: AppContext | null = null;
  const server = http.createServer((req, res) => {
    if (!context) return sendError(res, new Refusal('แอปกำลังเปิด ลองอีกครั้งในอีกครู่', 503));
    const ready = context, code = newFollow(), began = Date.now(), pathname = String(req.url ?? '/').split('?')[0];
    if (!pathname.startsWith('/api/')) return void handle(ready, req, res).catch((error) => sendError(res, error));
    res.setHeader('x-follow', code);
    res.once('finish', () => writeLine(config, { follow: code, company: (req as Asked).company ?? null, what: `${req.method} ${addressOf(req.method ?? 'GET', pathname)}`, result: res.statusCode, ms: Date.now() - began }));
    following(code, () => handle(ready, req, res).catch((error) => sendError(res, error, () => failed(ready, req, code))));
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject); // e.g. the port is in use: nothing else has happened yet
    server.listen(config.port, '127.0.0.1', () => {
      server.off('error', reject);
      try {
        const ready = createContext(config);
        const createdAccounts = !config.setup && auth.ensureStarterAccounts(ready.db, path.join(config.localDir, 'accounts.txt'), ready.companies);
        seedDepartments(ready);
        seedProjects(ready.db, ready.projects());
        if (config.latest) for (const project of ready.projects()) mendHalf({ db: ready.db, project }); // a save the last stop cut off
        recoverInterrupted(ready);
        if (config.latest) noteStart(ready.db);
        laySecret(ready);
        context = ready;
        ready.lane.recover();
        ready.queue.kick();
        server.once('close', () => ready.lane.close());
        // once a minute, while the app runs; it never keeps the app from closing
        const everyMinute = setInterval(() => { try { if (isRestoring()) return; handOver(ready); forgetTries(ready.db); } catch (error) { console.error('งานประจำนาทีไม่สำเร็จ:', error); } }, 60_000);
        everyMinute.unref();
        server.once('close', () => clearInterval(everyMinute));
        const port = (server.address() as { port: number }).port;
        resolve({ server, context: ready, url: `http://127.0.0.1:${port}`, createdAccounts });
      } catch (error) {
        server.close();
        reject(error);
      }
    });
  });
}

/** a request, and once it is known, the company of whoever sent it: for the log */
type Asked = http.IncomingMessage & { company?: string | null };

async function handle(context: AppContext, req: Asked, res: http.ServerResponse): Promise<void> {
  const port = (req.socket.address() as { port: number }).port;
  // a web page on another site cannot reach this app through a made-up host name (DNS rebinding)
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host ?? '')) throw new Refusal('host นี้ไม่ได้รับอนุญาต', 403);
  const url = new URL(req.url ?? '/', `http://${req.headers.host}`);
  if (!url.pathname.startsWith('/api/')) return serveStatic(context, url.pathname, req, res);
  if (isRestoring() && url.pathname !== '/api/owner/backups') throw new Refusal('กำลังกู้คืนข้อมูล รอสักครู่แล้วลองอีกครั้ง', 503);

  const method = req.method ?? 'GET', asFile = method === 'POST' && url.pathname === '/api/uploads'; // a file comes as its own bytes, all else as JSON
  const slot = context.config.latest && ['GET', 'PUT'].includes(method) && url.pathname.startsWith('/api/mcp-file/'); // an address that works once: its own secret opens it (capability/slots.ts)
  if (method !== 'GET' && !slot) guardWrite(req, port, asFile);
  const body = method === 'GET' || asFile || slot ? {} : await readBody(req, url.pathname.startsWith('/api/project-files/') ? FILE_BODY : url.pathname.startsWith('/api/mcp/') ? MCP_BODY : /^\/api\/(?:batches|admin\/systems|tools)(?:\/|$)/.test(url.pathname) ? ROWS_BODY : url.pathname === '/api/owner/agents-file' ? AGENT_BODY : /^\/api\/architect\/(?:draft|change|propose)$/.test(url.pathname) || /^\/api\/studio\/(?:draft|canvas)$/.test(url.pathname) ? SKILL_BODY : MAX_BODY);
  // an AI outside (MCP) comes with its key, never a cookie, and reaches only its tools (mcpTools.ts)
  if (url.pathname.startsWith('/api/mcp/')) return sendJson(res, 200, await mcpRequest(context, method, url.pathname, bearerOf(req), body));
  if (slot) { const done = await useSlot(context, url, req, res, SECURITY_HEADERS); return done ? sendJson(res, 200, done) : undefined; }
  const COOKIE = cookieOf(context.config);
  const token = readCookie(req, COOKIE);
  // trial buttons: the page asks whether to show them; the server decides again on every press
  const trialAllowed = auth.trialLoginAllowed(context.config.trialLogin, req.socket.remoteAddress);

  if (method === 'POST' && url.pathname === '/api/login') {
    const named = String(body.username ?? '').trim().toLowerCase().slice(0, 100);
    mayTry(context.db, named);
    const result = auth.login(context.db, String(body.username ?? ''), String(body.password ?? ''));
    if (!result) { countTry(context.db, named); throw new Refusal('ชื่อหรือรหัสผ่านไม่ถูก', 401); }
    clearTries(context.db, named);
    res.setHeader('Set-Cookie', `${COOKIE}=${result.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
    return sendJson(res, 200, describeUser(context, result.user, trialAllowed));
  }
  if (context.config.latest && url.pathname === '/api/setup') {
    if (method === 'GET') return sendJson(res, 200, { open: setupOpen(context) });
    if (method === 'POST') return sendJson(res, 200, doSetup(context, body));
  }
  if (context.config.latest && method === 'POST' && url.pathname === '/api/setup/check') return sendJson(res, 200, checkSecret(context, body));
  if (method === 'GET' && url.pathname === '/api/login/options') {
    return sendJson(res, 200, { ...(isGated(context) ? { gated: true } : {}), trial: trialAllowed, ...(context.config.latest ? { latest: true } : {}), ...(trialAllowed ? trialOptions(context) : { companies: [], accounts: [] }) });
  }
  if (method === 'POST' && url.pathname === '/api/login/trial') {
    if (!trialAllowed) throw new Refusal('เข้าดูแบบไม่ใส่รหัสใช้ได้เฉพาะในเครื่องที่เปิดโหมดทดลองไว้', 403);
    const result = auth.trialLogin(context.db, String(body.username ?? ''), context.companies);
    if (!result) throw new Refusal('ไม่มีบัญชีทดลองนี้', 404);
    res.setHeader('Set-Cookie', `${COOKIE}=${result.token}; HttpOnly; SameSite=Strict; Path=/; Max-Age=43200`);
    return sendJson(res, 200, describeUser(context, result.user, trialAllowed));
  }
  if (method === 'POST' && url.pathname === '/api/logout') {
    const now = auth.userFromToken(context.db, token);
    if (now) refuseOther(req, res, now); // a page left open by the person before must not sign this one out
    auth.logout(context.db, token);
    res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
    return sendJson(res, 200, { ok: true });
  }

  const user = auth.userFromToken(context.db, token);
  if (!user) throw new Refusal('ยังไม่ได้เข้าสู่ระบบ', 401);
  req.company = user.companyId;
  const resting = rests(context.db, user.companyId); // the owner of the app let the whole company rest
  return user.walker ? reallyBy(user.walker.id, () => serve(user)) : serve(user);

  // from here on it is known who asks
  async function serve(user: auth.User): Promise<void> {
    if (method === 'GET' && url.pathname === '/api/me') return sendJson(res, 200, { ...describeUser(context, user, trialAllowed), ...(resting ? { rests: RESTS } : {}) });
    refuseOther(req, res, user);
    if (method === 'POST' && url.pathname === '/api/me/password') {
      auth.setOwnPassword(context.db, user, token, body);
      return sendJson(res, 200, describeUser(context, { ...user, mustChangePassword: false }, trialAllowed));
    }
    if (method === 'POST' && url.pathname === '/api/session/role') { // the operator goes from one of their two accounts to the other; no second login (operator.ts)
      if (user.walker || user.journey) throw new Refusal('Only the operator of this app has two roles.', 403);
      switchSide(context.db, auth.hashToken(token ?? ''), body.role);
      return sendJson(res, 200, describeUser(context, auth.userFromToken(context.db, token)!, trialAllowed));
    }
    if (method === 'POST' && url.pathname === '/api/me/lang') return sendJson(res, 200, { lang: auth.setLang(context.db, user, body.lang) });
    if (resting) throw new Refusal(RESTS, 409);
    // came in with a temporary password: only setting their own works until then
    if (user.mustChangePassword) throw new Refusal('ตั้งรหัสผ่านของคุณเองก่อนใช้งาน', 403);
    if (method === 'GET' && url.pathname.startsWith('/api/files/')) return sendMediaFile(context, user, url.pathname, req, res, SECURITY_HEADERS);
    // ----- M2 -----
    if (context.config.latest && method === 'GET' && url.pathname.startsWith('/api/job-files/')) return sendJobFile(context, user, url, req, res, SECURITY_HEADERS);
    if (context.config.latest && asFile) return sendJson(res, 200, await takeUpload(context, user, url, req));
    // ----- M4 -----
    if (context.config.latest && method === 'GET' && url.pathname.startsWith('/api/take/')) return sendTaken(context, user, url, res, SECURITY_HEADERS);

    // the owner's back office: only the owner (anyone else 403); the owner reaches nothing of a company (404)
    if (url.pathname.startsWith('/api/owner/')) {
      const own = matchRoute(method, url.pathname, OWNER_ROUTES);
      if (!own) throw new Refusal('ไม่พบคำสั่งนี้', 404);
      const really = user.role === 'owner' || (user.walker && own.route.inShoes);
      if (!really || !can('owner', own.route.needs)) throw new Refusal('หน้านี้เป็นของเจ้าของแอปเท่านั้น', 403);
      if (method !== 'GET' && own.params.project) notArchived(context.db, own.params.project);
      if (own.route.raw) return own.route.raw(context, own.params, res, SECURITY_HEADERS);
      return sendJson(res, 200, await own.route.handle(context as Context, { user: auth.ownerBehind(context.db, user), shoes: user.walker ? user.username : null, params: own.params, query: url.searchParams, body, stepInto: (person) => auth.stepInto(context.db, token, person) }));
    }
    if (user.role === 'owner') throw new Refusal('ไม่พบคำสั่งนี้', 404);

    const match = matchRoute(method, url.pathname);
    if (!match || (match.route.latestOnly && !context.config.latest)) throw new Refusal('ไม่พบคำสั่งนี้', 404);
    // check 0: only this person's company
    const company = companyContext(context, user);
    // about the company, not one project (routes.ts "company"): it opens even while there is no project,
    // and what counts is the person's role in the company
    if (match.route.company) {
      if (!companyActionsIn(context, user.role).includes(match.route.needs)) throw new Refusal(match.route.path.startsWith('/api/admin/') ? 'หน้านี้เป็นของผู้ดูแลบริษัทเท่านั้น' : `สิทธิ์ ${ROLE_NAMES[user.role]} ทำคำสั่งนี้ไม่ได้`, 403);
      // a write that is about projects all the same (companyWrites.ts): none of them may have been put away
      const about = method === 'GET' || !context.config.latest ? [] : aboutProjects(company, match.route, match.params, body);
      for (const id of about) notArchived(context.db, id);
      const done = enter(context.db, about, match.route.path);
      try { return sendJson(res, 200, await inCompany(user.companyId as string, () => match.route.handle(company as Context, { user, params: match.params, query: url.searchParams, body }))); } finally { done(); }
    }
    // check 1: is this person in the project? (not in it → "not found") · check 2: may their role there do this?
    // or, for the addresses of one job: does it wait for their department? Then that job is theirs to read, and nothing else of its project
    const asked = match.route.inPath ? match.params.project : (headerOf(req, 'x-dotline-project') ?? headerOf(req, 'x-touchstone-project')), ofJob = match.route.ofJob && context.config.latest ? jobToRead(company, user, match.params.id) : null;
    const project = ofJob ?? pickProject(context.db, user, company.projects(), asked);
    // what is read may be of the first project of that person; what is written goes only where the page said, never into whichever project happens to stand first
    if (!ofJob && !asked && method !== 'GET') throw new Refusal('คำสั่งนี้ไม่ได้บอกว่าเป็นของโปรเจกต์ไหน จึงยังไม่ได้บันทึกอะไร โหลดหน้านี้ใหม่แล้วลองอีกครั้ง', 400, { code: 'project_wanted' });
    // put away by its own people: whoever builds it reads it as before, and nobody changes it, by no address, but to bring it back or to delete it
    const archived = context.config.latest && archivedOf(context.db, project.id) !== null, reads = archived && project.role !== 'admin' && buildsIn(context, user, project.id);
    if (archived && method !== 'GET' && !match.route.onArchived) notArchived(context.db, project.id);
    const mending = !archived && context.config.latest && project.made && (MENDS.includes(match.route.needs) || match.route.path === '/api/project-files/:project') && isPaused(context.db, project.id) && buildsIn(context, user, project.id), role: Role = mending || reads ? 'builder' : project.role;
    if (!mending && !reads && role !== 'admin' && isPaused(context.db, project.id) && !match.route.whilePaused) throw new Refusal(PAUSED + (buildsIn(context, user, project.id) ? inCompany(user.companyId as string, () => whyPaused(company, project.id)) : ''), 409);
    if (!actionsIn(context, user, project.id, role).includes(match.route.needs)) {
      throw new Refusal(context.config.latest && OWNS.includes(match.route.needs) ? 'ตั้งใช้จริงและย้อนรุ่นได้เฉพาะเจ้าของ workflow ของโปรเจกต์นี้' : `สิทธิ์ ${ROLE_NAMES[role]} ในโปรเจกต์นี้ทำคำสั่งนี้ไม่ได้`, 403);
    }
    if (match.route.needsWorkflow) requireWorkflow(project);
    // the handler sees this request's project and the person with their role in it
    // recorded answers are read and saved in this request's project only
    const scoped: Context = { ...company, project: { ...project, role }, ...(mending ? { mending: true as const } : {}), llm: withOperatorAi(context, withCompanyAi(context, forRecordings(context.llm, project.recordedDir), user.companyId as string), user, match.route.path, project.id) };
    const done = method === 'GET' || match.route.onArchived ? () => {} : enter(context.db, [project.id], match.route.path); // it is not put away while this is being answered
    try { sendJson(res, 200, await inCompany(user.companyId as string, () => match.route.handle(scoped, { user: { ...user, role }, params: match.params, query: url.searchParams, body }))); } finally { done(); }
  }
}

/** on this machine in trial mode, before anybody is in: the companies one may look into, by the names they have now, and the people of each with what they do */
function trialOptions({ db, companies }: AppContext) {
  const accounts = auth.trialAccounts(db, companies).map(({ companyId, person: _, ...a }) => ({ ...a, company: companyId, roleName: ROLE_NAMES[a.role] }));
  return { companies: companies.filter((c) => accounts.some((a) => a.company === c.id)).map((c) => ({ id: c.id, name: companyName(db, c.id), about: c.about })), accounts };
}

/** a page says whose it is (web/platform-admin/api.js). When another tab has signed in as somebody else since, it may neither read nor press as that person */
function refuseOther(req: http.IncomingMessage, res: http.ServerResponse, user: auth.User): void {
  const asked = req.headers['x-dotline-user'] ?? req.headers['x-touchstone-user']; // the older name: a page that was open before an update
  if (asked === undefined || asked === String(user.id)) return;
  for (const name of ['x-dotline-person', 'x-touchstone-person']) res.setHeader(name, 'other');
  throw new Refusal('เบราว์เซอร์นี้เข้าเป็นคนอื่นแล้วในอีกแท็บ แอปจะเปิดหน้าใหม่ให้', 409);
}

/** is this person one of the builders of this project, in the latest app? While it is paused their role in it reads as a user's (access.ts pausedProjects) */
const buildsIn = (context: AppContext, user: auth.User, projectId: string): boolean => context.config.latest && user.role === 'builder'
  && context.db.prepare("SELECT 1 FROM project_members WHERE project_id = ? AND user_id = ? AND role = 'builder'").get(projectId, user.id) !== undefined;
/** what the page of a paused project says: since when, how many jobs rest, and for those who build it or run the company who paused it and why */
function pauseOf(context: AppContext, user: auth.User, projectId: string) {
  const away = archivedOf(context.db, projectId), last = away ? undefined : inCompany(user.companyId as string, () => emergenciesOf(context, projectId, 1))[0], inside = user.role === 'admin' || buildsIn(context, user, projectId);
  const { n } = context.db.prepare(`SELECT COUNT(*) AS n FROM jobs WHERE project = ? AND trial = 0 AND state IN ('queued', 'running', 'asking', 'waiting', 'held') AND (? OR created_by = ?)`).get(projectId, inside ? 1 : 0, user.id) as { n: number };
  return { at: away?.at ?? (last?.pause ? last.at : null), jobs: n, ...(away ? { archived: true, by: away.name } : {}), ...(inside && last?.pause ? { by: last.by, why: last.why } : {}) };
}

/** for the builders of a paused project, in the latest app: who paused it and why (audit.ts); '' when nobody said */
function whyPaused(context: AppContext, projectId: string): string {
  const last = archivedOf(context.db, projectId) ? undefined : emergenciesOf(context, projectId, 1)[0];
  return last?.pause && last.why ? ` · ${last.by} พักไว้ เหตุผล: ${last.why}` : '';
}

/** is it in use: none of its versions, one that was never tested with a real AI (trial), or live; null while there is no workflow */
function standsOf(context: AppContext, p: Project): 'none' | 'trial' | 'live' | null { if (!p.hasWorkflow) return null; const live = getLive(context.db, p.workflowDir); return !live.version ? 'none' : live.trial ? 'trial' : 'live'; }

/** who is logged in, the projects they can open with their role in each, and what each role may do */
function describeUser(context: AppContext, user: auth.User, trialAllowed: boolean) {
  const all = companyContext(context, user).projects();
  const nameOf = (id: number | null) => (context.db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(id) as { name: string } | undefined)?.name ?? null;
  // a paused project comes last, to read one's own jobs in it (the admin sees it in its place, with everything)
  const projects = [...visibleProjects(context.db, user, all), ...pausedProjects(context.db, user, all)].map((p) => ({
    paused: isPaused(context.db, p.id), ...(context.config.latest && p.made && p.role !== 'admin' && isPaused(context.db, p.id) && !archivedOf(context.db, p.id) && buildsIn(context, user, p.id) ? { mends: true } : {}), ...(context.config.latest && isPaused(context.db, p.id) ? { pause: pauseOf(companyContext(context, user), user, p.id) } : {}),
    id: p.id, name: p.name, hasWorkflow: p.hasWorkflow, hasMap: p.hasMap, role: p.role, roleName: ROLE_NAMES[p.role === 'user' && isPaused(context.db, p.id) ? user.role : p.role], actions: p.role !== 'admin' && isPaused(context.db, p.id) ? (p.made && !archivedOf(context.db, p.id) && buildsIn(context, user, p.id) ? ['job.readOwn', ...actionsIn(context, user, p.id, 'builder').filter((a) => MENDS.includes(a))] : ['job.readOwn']) : actionsIn(context, user, p.id, p.role), open: whyNotOpen(context.db, p) === null,
    ...(context.config.latest ? { about: p.about, owner: nameOf(ownerIdOf(context.db, p.id)), owns: ownerIdOf(context.db, p.id) === user.id, has: hasOf(p), stands: standsOf(context, p), ran: context.db.prepare('SELECT 1 FROM jobs WHERE project = ? AND trial = 0 LIMIT 1').get(p.id) !== undefined } : {}), // the workflow owner: who to ask, and whether it is this person
  }));
  // companyActions: what this person may do outside any one project (the projects page, and an admin's company pages)
  // which way the AI is reached is for those who build: a user is never sent it
  const company = user.companyId ? companyName(context.db, user.companyId) : null;
  return { ...user, company, roleName: ROLE_NAMES[user.role], ...(user.role === 'user' ? {} : { llmMode: context.llm.mode }), projects, companyActions: companyActionsIn(context, user.role), trialLogin: trialAllowed, latest: context.config.latest };
}

const headerOf = (req: http.IncomingMessage, name: string): string | undefined => {
  const value = req.headers[name];
  return typeof value === 'string' && value ? decoded(value) : undefined;
};

/** a write must come as JSON from this app's own page (a form on another site cannot send JSON with these headers) */
function guardWrite(req: http.IncomingMessage, port: number, asFile = false): void {
  const origin = req.headers.origin;
  if (origin && ![`http://127.0.0.1:${port}`, `http://localhost:${port}`].includes(origin)) throw new Refusal('คำขอมาจากเว็บอื่น', 403);
  if (asFile) { if (req.headers['content-type'] !== 'application/octet-stream') throw new Refusal('ต้องส่งเป็นไฟล์', 415); return; } // no form of another site can send this type either
  if (!String(req.headers['content-type'] ?? '').startsWith('application/json')) throw new Refusal('ต้องส่งเป็น JSON', 415);
}

function readBody(req: http.IncomingMessage, most: number): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > most) {
        // the rest is read and thrown away, so that the answer reaches the person: a line cut off says only that the network failed. Without an end in sight it is cut
        reject(new Refusal(`ข้อมูลที่ส่งมาใหญ่เกินไป ส่งได้ไม่เกิน ${Math.round(most / 1024)} KB ต่อครั้ง`, 413));
        chunks.length = 0;
        if (size > most * 40) req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      if (!text) return resolve({});
      try {
        const parsed = JSON.parse(text);
        resolve(parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {});
      } catch {
        reject(new Refusal('JSON อ่านไม่ออก'));
      }
    });
    req.on('error', reject);
  });
}

function bearerOf(req: http.IncomingMessage): string | undefined {
  const match = String(req.headers.authorization ?? '').match(/^Bearer (\S+)$/);
  return match?.[1];
}

function readCookie(req: http.IncomingMessage, name: string): string | undefined {
  const cookies = String(req.headers.cookie ?? '').split(';').map((c) => c.trim().split('='));
  return cookies.find(([key]) => key === name)?.[1];
}

/** the pages that are open to anybody: they hold no word of the app */
const DOORS: Record<string, string> = { '/login': 'login/index.html', '/setup': 'login/index.html' };
/** the page of whoever is signed in. A role that has none in this version, or a temporary password, which no page can change, meets the sign-in page, which says so and signs them out (web/login/parts.js enter) */
const homeOf = (user: auth.User | null | undefined): string => (!user ? '/login' : (!user.mustChangePassword && { owner: '/platform-admin/', builder: '/studio/' }[user.role as string]) || '/login?nopage');
/** in an app with one operator, or one that waits for them, every other page is shut to whoever is not signed in: where to go instead. null: the page opens */
function doorOf(context: AppContext, pathname: string, isPage: boolean, req: http.IncomingMessage): string | null {
  const who = () => auth.userFromToken(context.db, readCookie(req, cookieOf(context.config)));
  if (!context.config.latest || !isPage || !isGated(context)) return pathname === '/' ? homeOf(who()) : null;
  const open = setupOpen(context), door = Object.hasOwn(DOORS, pathname) || pathname.startsWith('/login/');
  if (door) return open === (pathname === '/setup') ? null : open ? '/setup' : '/login';
  if (open) return '/setup';
  const user = who();
  if (!user) return `/login${/^\/(?:studio|platform-admin)\/?$/.test(pathname) ? `?to=${pathname.split('/')[1]}` : ''}`;
  return pathname === '/' ? homeOf(user) : null;
}
function serveStatic(context: AppContext, pathname: string, req: http.IncomingMessage, res: http.ServerResponse): void {
  const { latest } = context.config, to = doorOf(context, pathname, pathname.endsWith('/') || !path.extname(pathname) || decoded(pathname).toLowerCase().endsWith('.html'), req);
  if (to) { res.writeHead(302, { Location: to, 'Cache-Control': 'no-store', ...SECURITY_HEADERS }); return void res.end(); }
  if (latest && /^\/studio$/.test(pathname)) { res.writeHead(302, { Location: '/studio/', ...SECURITY_HEADERS }); return void res.end(); }
  const studio = latest && pathname.startsWith('/studio/') ? studioFile(decoded(pathname).slice('/studio/'.length)) : undefined; // Engineering (studio/files.ts)
  const relative = Object.hasOwn(DOORS, pathname) ? DOORS[pathname] : /^\/platform-admin\/?$/.test(pathname) ? 'platform-admin/index.html' : decoded(pathname).replace(/^\/+/, '');
  const file = studio ?? path.resolve(WEB_DIR, relative);
  // never outside web/
  if (studio === null || (!studio && !file.startsWith(WEB_DIR + path.sep)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8', ...SECURITY_HEADERS });
    res.end('Page not found');
    return;
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache', ...SECURITY_HEADERS });
  fs.createReadStream(file).pipe(res);
}

function sendJson(res: http.ServerResponse, status: number, data: unknown): void {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...SECURITY_HEADERS });
  res.end(JSON.stringify(data));
}

/** the app itself broke: it is written down for the owner of the app, and the person gets the code to say when they ask for help */
function failed(context: AppContext, req: http.IncomingMessage, code: string): string | null {
  let company: string | null = null;
  try { company = auth.userFromToken(context.db, readCookie(req, cookieOf(context.config)))?.companyId ?? null; } catch { /* the database may be what broke */ }
  return keepFailure(context.db, { method: req.method ?? 'GET', pathname: String(req.url ?? '/').split('?')[0], company, code });
}

function sendError(res: http.ServerResponse, error: unknown, keep: () => string | null = () => null): void {
  if (res.headersSent) return res.destroy();
  if (error instanceof Refusal) return sendJson(res, error.status, { error: error.message, ...error.more });
  const code = keep();
  console.error(...(code ? [code] : []), error);
  sendJson(res, 500, { error: `เซิร์ฟเวอร์มีปัญหา ลองใหม่อีกครั้ง${code ? ` ถ้ายังพัง แจ้งปัญหาพร้อมรหัสติดตาม ${code}` : ' ถ้ายังพังให้ดูหน้าต่างที่เปิดแอป'}`, ...(code ? { code } : {}) });
}
