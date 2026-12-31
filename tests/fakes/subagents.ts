// Two made-up subagents, laid into a database as a package would: for tests and pictures until one comes from the lab.
import type { DatabaseSync } from 'node:sqlite';

export const FAKE_SUBS = [
  { agent: 'lead', slots: { ask: 1 }, card: { name: 'Lead', does: 'อ่านงาน แล้วบอกว่าต้องถามอะไรก่อน', reads: 'อ่านงานที่เล่า ชื่อเอกสาร และชื่อทีม' } },
  { agent: 'node-designer', slots: { layout: 1 }, card: { name: 'Node Designer', does: 'วางขั้นของงานและแบบฟอร์ม', reads: 'อ่านงานที่เล่า ชื่อเอกสาร และชื่อทีม' } },
  { agent: 'reviewer', slots: { check: 1 }, card: { name: 'Reviewer', does: 'อ่านร่างทั้งชิ้น แล้วบอกว่าลืมอะไร', reads: 'อ่านงานที่เล่าและร่าง' } },
];
export function laySubs(db: Pick<DatabaseSync, 'prepare'>, by: number, version = 1): void {
  for (const s of FAKE_SUBS) db.prepare("INSERT INTO app_subagents (agent, version, card, slots, model, effort, limits, orders, changed, evidence, made, source, taken_by, taken_at) VALUES (?, ?, ?, ?, 'claude-sonnet-5-6', 'low', '{\"seconds\":60}', ?, ?, 'null', 'lab', ?, ?, ?)")
    .run(s.agent, version, JSON.stringify(s.card), JSON.stringify(s.slots), `## part: system\nYou are ${s.card.name}, version ${version}. You do one part of the work of the architect.\n`, version === 1 ? 'รุ่นแรก' : 'ดีขึ้น', `${s.agent}-${version} fake`, by, '2026-12-28T00:00:00.000Z');
}
