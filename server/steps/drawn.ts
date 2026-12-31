// A step the page itself does: pictures (or a clip) drawn in the browser from a template of the release and what was filled in, no AI and no script of this machine. The page sends them with the job, one
// file a part; here each is looked at and kept as a file of the job. One that is not good is drawn again alone, at the gate after it (again()).
import fs from 'node:fs';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { inTransaction } from '../db.ts';
import { againOf, type Compared } from '../local/again.ts';
import { freeName, keepFile, outputPath, shaOf } from '../outputs.ts';
import { addTask, gateOf, madeOf, note, partsOf, set, tasksOfRun, type Made } from '../local/tasks.ts';
import type { FlowStep } from '../project.ts';
import { TYPES, uploadFor, uploadPath, uploadsOf, putInJob, type Upload } from '../uploads.ts';
import { nowIso, Refusal, sha16 } from '../util.ts';
import type { KindRun } from './kinds.ts';
import { Stopped } from './made.ts';

type Slot = { id: string; name: string; kinds: string[]; must: boolean };
export type DrawnPart = { id: string; name: string; w: number; h: number; ends: 'png' | 'mp4' };
/** what each template is given, and what it gives. */
export const TEMPLATES: Record<string, { name: string; what: string; takes: Slot[]; parts: DrawnPart[]; tones: string[]; own?: true }> = {
  card: { name: 'การ์ดสินค้า', what: 'หนึ่งภาพสี่เหลี่ยมจัตุรัส มีรูป ชื่อ ราคา และจุดเด่น', tones: ['อุ่น', 'เทา', 'เข้ม'], takes: [{ id: 'photo', name: 'รูปสินค้า', kinds: ['file'], must: false }, { id: 'name', name: 'ชื่อสินค้า', kinds: ['text', 'long'], must: true }, { id: 'price', name: 'ราคา', kinds: ['number', 'text'], must: false }, { id: 'points', name: 'จุดเด่น', kinds: ['long', 'text'], must: false }],
    parts: [{ id: 'card', name: 'การ์ดสินค้า', w: 1080, h: 1080, ends: 'png' }] },
  banners: { name: 'แบนเนอร์สามขนาด', what: 'สี่เหลี่ยมจัตุรัส แนวตั้ง และแนวนอน จากคำและรูปเดียวกัน', tones: ['อุ่น', 'เทา', 'เข้ม'], takes: [{ id: 'photo', name: 'รูปสินค้า', kinds: ['file'], must: false }, { id: 'name', name: 'ชื่อสินค้า', kinds: ['text', 'long'], must: true }, { id: 'line', name: 'ข้อความบนภาพ', kinds: ['text', 'long'], must: true }, { id: 'price', name: 'ราคา', kinds: ['number', 'text'], must: false }],
    parts: [{ id: 'square', name: 'สี่เหลี่ยมจัตุรัส', w: 1080, h: 1080, ends: 'png' }, { id: 'tall', name: 'แนวตั้ง', w: 1080, h: 1920, ends: 'png' }, { id: 'wide', name: 'แนวนอน', w: 1200, h: 400, ends: 'png' }] },
  clip: { name: 'คลิปสั้นแนวตั้ง', what: 'ฉากและตัวละครที่วาดด้วยโปรแกรม พูดตามบทที่กรอก ไม่มีเสียง', own: true, tones: [], takes: [{ id: 'script', name: 'บท', kinds: ['long', 'text'], must: true }], parts: [{ id: 'clip', name: 'คลิป', w: 1080, h: 1920, ends: 'mp4' }] },
};
export type DrawnStep = FlowStep & { template: string; tone?: string; with?: Record<string, string> };
/** the field of the form a part is sent in; nobody sees it on the form */
export const fieldOf = (part: string): string => `drawn-${part}`;

/** the size a PNG says it has; null: no PNG */
export const sizeOf = (head: Buffer): { w: number; h: number } | null => (head.length >= 24 && head.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n' && head.toString('latin1', 12, 16) === 'IHDR' ? { w: head.readUInt32BE(16), h: head.readUInt32BE(20) } : null);
function lookAt(context: Pick<Context, 'config'>, part: DrawnPart, file: Upload): string | null {
  if (file.kind !== part.ends) return `${part.name}: ต้องเป็น ${part.ends} แต่ได้ ${file.kind}`;
  if (part.ends !== 'png') return null;
  const fd = fs.openSync(uploadPath(context.config, file.id), 'r'), head = Buffer.alloc(32);
  try { fs.readSync(fd, head, 0, 32, 0); } finally { fs.closeSync(fd); }
  const size = sizeOf(head);
  return size?.w === part.w && size.h === part.h ? null : `${part.name}: ต้องขนาด ${part.w} × ${part.h} แต่ได้ ${size ? `${size.w} × ${size.h}` : 'ไฟล์ที่อ่านขนาดไม่ออก'}`;
}
const keep = (context: Context, job: string, part: DrawnPart, file: Upload): Made => ({ ...keepFile(context.config, job, freeName(context.config, job, `${part.id}.${part.ends}`), uploadPath(context.config, file.id), file.sha256), kind: TYPES[file.kind].of });

export const drawn: KindRun = (at, raw, state) => {
  const step = raw as DrawnStep, template = TEMPLATES[step.template], { context, job } = at;
  if (!template) throw new Refusal(`แอปนี้ไม่มีแม่แบบ "${step.template}"`, 409);
  const parts = template.parts, input = parts.map((p) => `${p.name} ${p.w} × ${p.h}`).join('\n');
  if (!job) { const words = `งานจริงจะได้ ${parts.map((p) => p.name).join(', ')}`; state.draft = [state.draft, words].filter(Boolean).join('\n'); return void at.done(null, 'ภาพวาดในหน้าเว็บตอนส่งงานจริง การลองไม่ได้วาด', { input, output: words }); }
  const files = uploadsOf(context.db, job), given = parts.map((p) => ({ p, file: files.find((f) => f.field === fieldOf(p.id)) })), lost = given.filter((g) => !g.file), wrong = given.flatMap((g) => (g.file ? [lookAt(context, g.p, g.file)] : [])).filter((w): w is string => w !== null);
  if (lost.length || wrong.length) { const why = [...lost.map((g) => `ไม่มีไฟล์ "${g.p.name}"`), ...wrong].join(' · '); at.done(false, why, { input, output: why, path: 'stop' }); throw new Stopped(`หยุดที่ขั้น "${step.name}": ${why}`, { kind: 'drawn' }); }
  const { id: run } = context.db.prepare("SELECT id FROM runs WHERE job_id = ? AND state = 'running' ORDER BY round DESC LIMIT 1").get(job) as { id: string }, had = partsOf(context.db, run, step.id);
  if (!had.length) for (const [i, { p, file }] of given.entries()) finish(context, addTask(context.db, { job, run, step: step.id, entry: 'page', sha: sha16(step), unitName: 'ไฟล์', seq: i, part: { id: p.id, name: p.name, units: 1 }, asked: null }), keep(context, job, p, file as Upload));
  state.machine = true; state.read = null;
  at.done(true, `${parts.length} ไฟล์ ชนิด${parts.some((p) => p.ends === 'png') ? 'และขนาด' : ''}ตรงแบบ วาดในหน้าเว็บ ไม่ใช้ AI`, { input, output: given.map((g) => `${g.p.name}  ${g.file!.bytes} bytes  ${g.file!.sha256.slice(0, 16)}`).join('\n') });
  return undefined;
};
const finish = ({ db }: Context, task: number, made: Made): void => { const at = nowIso(); set(db, task, { state: 'done', unit_done: 1, started_at: at, ended_at: at, made: JSON.stringify([made]), tree: made.sha256, bytes: made.bytes }); };

/** the step that drew what this job waits with, and its template: what the page needs to draw one again */
export function drawnStepOf(steps: FlowStep[], ids: string[]): { step: DrawnStep; parts: DrawnPart[] } | null {
  const step = steps.findLast((s) => s.kind === 'drawn' && ids.includes(s.id)) as DrawnStep | undefined;
  return step && TEMPLATES[step.template] ? { step, parts: TEMPLATES[step.template].parts } : null;
}
/** one part drawn again: it takes the place of the one before, and the others are not touched: their files are read before and after, and compared. The caller has looked at who asks (jobDecide.ts) */
export function drawAgain(context: Context, user: User, job: string, run: { id: string; state: string; at_step: string | null }, found: { step: DrawnStep; parts: DrawnPart[] }, asked: { part: string; upload: string; reason: string; words: string }, alsoWrite: () => void): void {
  const { db, config } = context, part = found.parts.find((p) => p.id === asked.part), was = partsOf(db, run.id, found.step.id).find((t) => t.part === asked.part);
  if (!part || !was) throw new Refusal('ไม่พบส่วนนี้ในงาน', 404);
  const file = uploadFor(db, { project: context.project.id, user: user.id, field: fieldOf(part.id) }, asked.upload), wrong = lookAt(context, part, file);
  if (wrong) throw new Refusal(wrong, 409);
  const others = tasksOfRun(db, run.id).filter((t) => t.part !== part.id && madeOf(t).length), prints = () => Object.fromEntries(others.map((t) => [t.id, shaOf(fs.readFileSync(outputPath(config, job, madeOf(t)[0].name)))])), before = prints(), made = keep(context, job, part, file), after = prints();
  inTransaction(db, () => {
    alsoWrite();
    putInJob(db, file.id, job);
    note(db, job, 'again', { user: user.id, more: { run: run.id, part: part.id, gate: gateOf(db, run), reason: asked.reason, words: asked.words, before } });
    const { id } = againOf(db, run.id) as { id: number };
    set(db, was.id, { state: 'replaced' });
    finish(context, addTask(db, { job, run: run.id, step: found.step.id, entry: 'page', sha: sha16(found.step), unitName: 'ไฟล์', seq: was.seq, part: { id: part.id, name: part.name, units: 1 }, asked: id }), made);
    note(db, job, 'kept', { more: { part: part.id, same: others.every((t) => before[t.id] === after[t.id]), files: others.map((t) => ({ step: t.step, part: t.part, name: t.part_name, before: before[t.id], after: after[t.id] })) } satisfies Compared });
  });
}
