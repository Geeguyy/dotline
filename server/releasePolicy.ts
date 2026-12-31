// นโยบายส่งมอบ, in the latest app only: when the workflow owner may set a version live alone, and when a second person must look first.
// The base rule is code (releaseRisk.ts): high risk always needs a second person. A company's admin can only ask for more: every time, or every
// time in chosen projects. Kept in company_settings, so the app on 8982 never reads it and no table changes. There is one way to a second
// person: the request of reviews.ts. The owner's own press is refused until they approved exactly this version (deliver.ts).
import { ownerIdOf, isPaused } from './access.ts';
import { record, deliveriesOf } from './audit.ts';
import type { User } from './auth.ts';
import { currentCompany, getCompanySetting, setCompanySetting } from './companyScope.ts';
import type { AppContext, Context } from './context.ts';
import { inTransaction } from './db.ts';
import { latestEval, proofOfRun } from './evals.ts';
import { waysOf } from './compare/ways.ts';
import { inEnglish } from './flowDiff.ts';
import { readsOf } from './connectors/names.ts';
import { offWords, takenOff, toBeSeen } from './important.ts';
import type { PlanMap } from './plan.ts';
import { flowOf, readMap, type Project } from './project.ts';
import { riskOf, type Risk } from './releaseRisk.ts';
import { scriptsOf } from './local/ready.ts';
import { approvalOf, authorOf, readersOf, sentence } from './reviews.ts';
import { Refusal } from './util.ts';
import { getLive, getVersion } from './versions.ts';
import { asksAi } from './workflow.ts';

const KEY = 'releasePolicy';
/** risk = a second person when the risk is high · always = every time; projects: always there, whatever the mode */
export type Policy = { mode: 'risk' | 'always'; projects: string[] };

export function readPolicy(context: AppContext): Policy {
  const text = getCompanySetting(context.db, KEY, '');
  if (!text) return { mode: 'risk', projects: [] };
  try {
    const { mode, projects } = JSON.parse(text) as Partial<Policy>;
    return { mode: mode === 'risk' ? 'risk' : 'always', projects: Array.isArray(projects) ? projects.map(String) : [] };
  } catch { return { mode: 'always', projects: [] }; } // what cannot be read is never read as the easier rule
}

/** what a delivery stands on: the last test of the version, by the AI calls it needed (evals.ts). Only real = every one was answered by a real AI */
export type Evidence = { kind: ReturnType<typeof proofOfRun> | 'missing'; right?: number; total?: number; runAt?: string };
export function evidenceOf(context: Context, version: string): Evidence {
  const run = latestEval(context, version);
  return run ? { kind: proofOfRun(run), right: run.results.filter((r) => r.right).length, total: run.results.length, runAt: run.runAt } : { kind: 'missing' };
}

const NOT_REAL: Record<Exclude<Evidence['kind'], 'real'>, string> = { recorded: 'หลักฐานเป็นคำตอบที่อัดไว้', 'stand-in': 'หลักฐานมาจากตัวแทนในเครื่อง ไม่ใช่ AI', mixed: 'หลักฐานมีคำตอบที่อัดไว้ปนอยู่', code: 'หลักฐานมาจากโค้ดอย่างเดียว ไม่ได้ถาม AI', unknown: 'ไม่รู้ว่า AI จริงตอบครบทุกครั้งไหม', missing: 'ยังไม่มีผลทดสอบ' };
/** production takes only evidence of a real AI (D05 rule 8). This app is a preview, so today this refuses nothing; the condition stands for the day it is not */
export function evidenceEnough(context: Context, version: string): void {
  if (!context.config.latest || context.config.environment !== 'production') return;
  const { kind } = evidenceOf(context, version);
  if (kind === 'code' && !asksAi(context.project, getVersion(context.project.workflowDir, version))) return; // no AI in it: code has looked at all there is
  if (kind !== 'real') throw new Refusal(`${version} ใช้เปิดงานจริงไม่ได้ เพราะ${NOT_REAL[kind]} ต้องทดสอบกับ AI จริงก่อน`, 409);
}

/** the latest app: a version that asks an AI, and whose tests no real AI has answered, can be in use only as a trial, and everybody who meets it reads so */
export const onTrial = (context: Context, version: string): boolean => context.config.latest && asksAi(context.project, getVersion(context.project.workflowDir, version)) && evidenceOf(context, version).kind !== 'real';

/** does putting this version in use need a second person, and why, in words · company: 'always' when the admin asked for every time */
export function needsOf(context: Context, version: string): { risk: Risk; second: boolean; why: string[] } {
  const { project } = context, live = getLive(context.db, project.workflowDir).version, policy = readPolicy(context);
  const next = getVersion(project.workflowDir, version), own = riskOf(live ? getVersion(project.workflowDir, live) : null, next, flowOf(project, next).steps, readMap(project) as PlanMap | null);
  const gone = context.config.latest ? toBeSeen(context, version).map((t) => offWords(t, version)) : [], risk: Risk = gone.length ? { ...own, level: 'high', reasons: [...own.reasons, ...gone] } : own;
  const why = [
    ...(own.level === 'high' ? ['ความเสี่ยงสูง'] : []), ...(gone.length ? ['มีเคสสำคัญที่ถูกเอาออก'] : []),
    ...(policy.mode === 'always' ? ['บริษัทตั้งให้มีคนที่สองดูทุกครั้ง'] : policy.projects.includes(project.id) ? ['บริษัทตั้งให้โปรเจกต์นี้มีคนที่สองดูทุกครั้ง'] : []),
  ];
  return { risk, second: why.length > 0, why };
}

const englishOf = ({ db, project }: Context, version: string) => { const live = getLive(db, project.workflowDir).version; return inEnglish(live && live !== version ? getVersion(project.workflowDir, live) : null, getVersion(project.workflowDir, version)); };
/** what the pages of whoever decides say, the same for the owner and the second person */
export function releaseView(context: Context, version: string) {
  const author = authorOf(context, version);
  const { risk, second, why } = needsOf(context, version);
  const kind = evidenceOf(context, version).kind;
  return { risk, needs: second, needsWhy: why, evidenceKind: kind === 'code' && !asksAi(context.project, getVersion(context.project.workflowDir, version)) ? 'no-ai' : kind, trial: onTrial(context, version), off: takenOff(context, version), english: englishOf(context, version), ways: waysOf(context, version), scripts: scriptsOf(context, context.project, version), reads: readsOf(context, getVersion(context.project.workflowDir, version)), environment: context.config.environment, author: author.name };
}

/** what the log keeps of a delivery beside who and why */
export function releaseFacts(context: Context, version: string) {
  const { risk, second } = needsOf(context, version), off = takenOff(context, version).filter((t) => t.passed).map((t) => offWords(t, version)); // the others stand in the reasons of the risk
  return { risk: risk.level, reasons: risk.reasons, compared: risk.compared, needed: second, ...(off.length ? { off } : {}), evidence: evidenceOf(context, version), environment: context.config.environment };
}

/** the owner's own press: refused when a second person must look and has not approved it as it is now, with who that is */
export function ownerMayDeliver(context: Context, user: User, version: string): void {
  const { second, why, risk } = needsOf(context, version);
  if (!second || approvalOf(context, version)) return;
  const names = readersOf(context, context.project, user.id, version).map((r) => r.name).join(', ') || 'ผู้ดูแลของบริษัท';
  throw new Refusal(`${version} ต้องมีคนที่สองดูก่อน เพราะ${why.join(' และ')}${risk.reasons.length ? ` (${risk.reasons.join(' · ')})` : ''} กด "ขอให้คนที่สองดูก่อน" คนที่สองคือ ${names}`, 409);
}

// ---------- the admin's page ----------

const withWorkflow = (context: AppContext): Project[] => context.projects().filter((p) => p.hasWorkflow);

export function policyPage(context: AppContext) {
  const policy = readPolicy(context), { db } = context;
  const set = db.prepare('SELECT users.display_name AS by, company_settings.updated_at AS at FROM company_settings LEFT JOIN users ON users.id = company_settings.updated_by WHERE company_settings.company_id = ? AND key = ?').get(currentCompany(), KEY) as { by: string | null; at: string } | undefined;
  return {
    policy, set: set ? { ...set } : null, environment: context.config.environment,
    projects: withWorkflow(context).map((p) => {
      const live = getLive(db, p.workflowDir), ownerId = ownerIdOf(db, p.id);
      return {
        id: p.id, name: p.name, paused: isPaused(db, p.id), live: live.version || null, previous: live.previous,
        owner: (db.prepare('SELECT display_name AS name FROM users WHERE id = ?').get(ownerId) as { name: string } | undefined)?.name ?? null,
        rule: policy.mode === 'always' || policy.projects.includes(p.id) ? 'always' : 'risk',
        second: ownerId ? readersOf(context, p, ownerId).map((r) => r.name) : [], // who the owner's request goes to; empty = the admin
      };
    }),
    deliveries: deliveriesOf(context, 12),
  };
}

/** a policy as one text, whatever the order of its projects; anything that is not one gives '' and matches none */
const markOf = (p: unknown): string => { const { mode, projects } = (p ?? {}) as Partial<Policy>; return mode && Array.isArray(projects) ? JSON.stringify([mode, [...projects].sort()]) : ''; };

export function savePolicy(context: AppContext, admin: User, body: { mode?: unknown; projects?: unknown; reason?: unknown; against?: unknown }) {
  if (body.mode !== 'risk' && body.mode !== 'always') throw new Refusal('เลือกว่าให้คนที่สองดูเมื่อเสี่ยงสูง หรือทุกครั้ง');
  if (!Array.isArray(body.projects) || body.projects.some((id: unknown) => typeof id !== 'string')) throw new Refusal('บอกรายการโปรเจกต์ที่ต้องมีคนที่สองทุกครั้งด้วย ไม่มีก็ส่งรายการว่าง');
  const why = sentence(body.reason, 'เขียนเหตุผลก่อน ข้อความนี้ลงบันทึกของบริษัท'), names = new Map(withWorkflow(context).map((p) => [p.id, p.name]));
  const projects = [...new Set(body.projects as string[])];
  if (projects.some((id) => !names.has(id))) throw new Refusal('ไม่พบโปรเจกต์นี้ในบริษัทของคุณ', 404);
  const before = readPolicy(context), next: Policy = { mode: body.mode, projects };
  const said = (p: Policy) => ({ mode: p.mode, projects: p.projects.map((id) => names.get(id) ?? id) });
  inTransaction(context.db, () => {
    // two admins at once: the second one is told, and overwrites nothing
    if (markOf(body.against) !== markOf(before)) throw new Refusal('นโยบายเปลี่ยนไปแล้วหลังจากที่คุณเปิดหน้านี้ เปิดใหม่เพื่อดูก่อนตั้ง', 409);
    setCompanySetting(context.db, KEY, JSON.stringify(next), admin.id);
    record(context.db, admin, 'policy.set', 'นโยบายส่งมอบ', { from: said(before), to: said(next), why });
  });
  return policyPage(context);
}
