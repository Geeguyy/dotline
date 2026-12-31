// Which AI answers in the test room (lab.ts): the stand-in of this machine, or the owner's own Claude account, for as many calls as they typed. The account is asked for no other company (llm.ts OWNERS).
// It is turned on by a press and by nothing else; each time it is, the count begins again. The count is a file beside the projects of the room (ai/realCalls.ts), written before a call goes out.
import path from 'node:path';
import { getCompanySetting } from '../companyScope.ts';
import type { Config } from '../config.ts';
import type { Db } from '../db.ts';
import type { Llm, Route } from '../llm.ts';

export const LAB_CALLS = 20;
export const labDir = (config: Pick<Config, 'dataDir'>): string => path.join(config.dataDir, 'lab');
/** where the projects of the room are: in the data folder, never among the real ones */
export const labProjects = (config: Pick<Config, 'dataDir'>): string => path.join(labDir(config), 'Projects');
export const isLab = (db: Db, company: string | null): boolean => company !== null && db.prepare('SELECT 1 FROM companies WHERE id = ? AND lab = 1').get(company) !== undefined;
const own: Route = { brand: 'claude', way: 'account' };

const kept = (db: Db, company: string): { way: 'stand-in' | 'own'; limit: number } => {
  const [way, limit] = getCompanySetting(db, 'labAi', '', company).split(' ');
  return way === 'own' && Number(limit) > 0 ? { way, limit: Number(limit) } : { way: 'stand-in', limit: LAB_CALLS };
};
/** the account with the count of the room, for the company in hand; null: it is not the room, or it was not turned on */
export function ownAccountFor(config: Config, db: Db, company: string | null): Config | null {
  if (!isLab(db, company)) return null;
  const { way, limit } = kept(db, company as string);
  return way === 'own' ? { ...config, realCallShare: limit, realCallShares: {}, dataDir: labDir(config) } : null;
}
/** everything the room asks goes to the account once it is on: the recorded answers of the samples too */
export function withLabAi(context: { config: Config; db: Db }, llm: Llm, company: string): Llm {
  if (!ownAccountFor(context.config, context.db, company)) return llm;
  const real = (route?: Route): Route => (route && !['recorded', 'stand-in'].includes(route.way) ? route : own);
  return { ...llm, mode: 'claude-local', route: own, made: own, once: true, ask: (request) => llm.ask({ ...request, route: real(request.route) }) };
}
