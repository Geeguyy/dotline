// What stands against putting a version that came from a Lab into use (docs/lab-link/CONTRACT.md 6 and 8): an approval for tests only, outside an app started as a test; a version Lab has withdrawn.
// A version that already works keeps working: these are asked only of a press that brings one into use.
import type { Db } from '../../db.ts';
import { setting } from '../../env.ts';
import { nowIso, Refusal } from '../../util.ts';
import type { LinkFrom } from '../shelf.ts';

/** the app was started for the walk of a test (DOTLINE_LAB_LINK_ENV=test): only there may a version approved for tests be put into use */
export const isTestApp = (): boolean => setting('LAB_LINK_ENV') === 'test';
export function linkOf(db: Db, agent: string, version: number): LinkFrom | null {
  const row = (db.prepare('SELECT link FROM app_agent_versions WHERE agent = ? AND version = ? UNION ALL SELECT link FROM app_subagents WHERE agent = ? AND version = ?').get(agent, version, agent, version) as { link: string | null } | undefined);
  return row?.link ? JSON.parse(row.link) as LinkFrom : null;
}
/** the hash of the package on this shelf; null: it came with the app */
export const shaOf = (db: Db, agent: string, version: number): string | null => (db.prepare('SELECT package_sha256 AS sha FROM app_agent_versions WHERE agent = ? AND version = ? UNION ALL SELECT package_sha256 FROM app_subagents WHERE agent = ? AND version = ?').get(agent, version, agent, version) as { sha: string | null } | undefined)?.sha ?? null;
/** a press that names a version may say which package it means (package_sha256; null: one without a package, such as one that came with the app): the app and a Lab can each have a version of the same number, and then the number alone names two things.
 *  Not named, it is the one on the shelf, as before */
export function mustBePackage(db: Db, body: Record<string, unknown>): void {
  if (body.package_sha256 === undefined || body.version === undefined) return;
  const agent = String(body.fill ?? body.agent ?? ''), version = Number(body.version);
  if (shaOf(db, agent, version) !== body.package_sha256) throw new Refusal(`${agent} รุ่น ${version} ที่อยู่ในแอปเป็นอีกชุดหนึ่ง ไม่ใช่ชุดที่เลือกไว้`, 409);
}
/** a Lab took these very bytes back, whichever Lab is connected now: a name and a number are not asked, for another Lab may use the same ones for other bytes */
export const withdrawnInLab = (db: Db, packageSha: string | null | undefined): boolean => Boolean(packageSha && db.prepare('SELECT 1 FROM lab_link_withdrawn WHERE package_sha256 = ?').get(packageSha));
export function rememberWithdrawn(db: Db, of: { kind: string; id: string; version: number; sha: string | null | undefined; lab: string | null }): void {
  if (of.sha) db.prepare('INSERT OR IGNORE INTO lab_link_withdrawn (package_sha256, kind, id, version, lab, at) VALUES (?, ?, ?, ?, ?, ?)').run(of.sha, of.kind, of.id, of.version, of.lab, nowIso());
}
/** why this version may not be put into use by a press now; null: it may */
export function whyNotActivate(db: Db, agent: string, version: number, name: string): string | null {
  const link = linkOf(db, agent, version);
  if (withdrawnInLab(db, shaOf(db, agent, version))) return `Lab ถอน ${name} รุ่น ${version} แล้ว จึงเอาเข้าใช้ใหม่ไม่ได้ ตัวที่ใช้อยู่แล้วยังทำงานต่อจนกว่าคุณจะเปลี่ยน`;
  if (link?.approval?.scope === 'test' && !isTestApp()) return `${name} รุ่น ${version} ได้รับอนุมัติเพื่อทดสอบเท่านั้น ใช้ทั้งแอปได้เฉพาะแอปที่เปิดเป็นแอปทดสอบ (DOTLINE_LAB_LINK_ENV=test)`;
  return null;
}

/** what a real AI showed in Lab of the very bytes on this shelf, as the last sync said it. old: that sync is not the last try, so it is said as old */
export type LabProof = { of: { kind: 'agent' | 'team'; version: number; right: number; of: number }[]; old: boolean; asOf: string | null };
/** null: nothing on the shelf from Lab, other bytes, simulated only, or no longer listed. The team is the last one imported that seats these bytes, and it too must be the bytes Lab measured */
export function labProofOf(db: Db, agent: string, version: number): LabProof | null {
  const sha = shaOf(db, agent, version);
  if (!sha) return null;
  const real = (kind: 'agent' | 'team', id: string, v: number, bytes: string): LabProof['of'] => {
    const row = db.prepare('SELECT evidence FROM lab_link_versions WHERE kind = ? AND id = ? AND version = ? AND package_sha256 = ? AND listed = 1').get(kind, id, v, bytes) as { evidence: string | null } | undefined, e = JSON.parse(row?.evidence ?? 'null');
    return e?.real === true && Number.isInteger(e.passed) && Number.isInteger(e.of) && e.of > 0 && e.passed >= 0 && e.passed <= e.of ? [{ kind, version: v, right: e.passed, of: e.of }] : [];
  };
  const team = (db.prepare('SELECT team, version, seats, package_sha256 AS sha FROM app_agent_teams ORDER BY taken_at DESC, rowid DESC').all() as { team: string; version: number; seats: string; sha: string }[]).find((t) => (JSON.parse(t.seats) as { agent?: string; version?: number; package_sha256?: string }[]).some((s) => s.agent === agent && s.version === version && s.package_sha256 === sha));
  const of = [...(team ? real('team', team.team, team.version, team.sha) : []), ...real('agent', agent, version, sha)];
  if (!of.length) return null;
  const link = db.prepare('SELECT state, tried_at, ok_at FROM lab_link WHERE id = 1').get() as { state: string; tried_at: string | null; ok_at: string | null } | undefined;
  return { of, old: !(link?.state === 'connected' && link.ok_at === link.tried_at), asOf: link?.ok_at ?? null };
}
export const labProofWords = (p: LabProof): string => `สอบใน Lab ด้วย AI จริง ${p.of.map((x) => `${x.right}/${x.of} (${x.kind === 'team' ? 'ทีม' : 'agent '}รุ่น ${x.version})`).join(' · ')}${p.old ? ' ตามข้อมูลเก่า' : ''}`;
