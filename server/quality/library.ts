// Skills as things with versions (things/skill/<id>/v<N>.json) in a project drawn on the pages: which steps and which versions of the workflow use one, a new version of its words, a new one, one that is
// brought in as text. And คลัง: what one project shares (draft/shared.json) another project of the same company takes as a copy that says where it came from; the copy changes with nobody.
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import type { Project } from '../project.ts';
import { readFile, walk } from '../projectParts.ts';
import { saveFile } from '../projectStore.ts';
import { printOf } from '../publish.ts';
import { sentence } from '../reviews.ts';
import { nowIso, Refusal } from '../util.ts';
import { getLive } from '../versions.ts';
import { putStand, stand, standsOf } from './stand.ts';

type Thing = Record<string, any> & { kind: string; id: string; version: number; name: string };
const list = (x: unknown): any[] => (Array.isArray(x) ? x : []);
export const thingsIn = (project: Project, kinds: string[]): Thing[] => walk(project, ['things']).files.filter((f) => kinds.some((k) => f.startsWith(`things/${k}/`))).flatMap((f) => { const v = readFile(project, f)?.value as Thing | null | undefined; return v ? [v] : []; }).sort((a, b) => a.version - b.version);
/** the words an AI is given of a skill, as publish.ts puts them into a version */
export const textOf = (t: Thing): string => list(t.spec?.steps).map((s, i) => `${i + 1}. ${String(s?.do ?? '').trim()}${String(s?.pass ?? '').trim() ? ` (${String(s.pass).trim()})` : ''}`).join('\n') || String(t.spec?.text ?? '').trim() || String(t.what ?? '').trim();
const refs = (id: string, ref: string): number | null => { const m = /^(?:skill:)?([a-z0-9-]+)@(\d+)$/.exec(ref); return m && m[1] === id ? Number(m[2]) : null; };

/** does a kept version hold these very words? null: it does not have this one */
const holds = (release: Thing, t: Thing): boolean | null => { const p = list(release.spec?.pieces).find((x) => refs(t.id, String(x?.ref)) === t.version); return p ? p.print === printOf(t) : null; };

export function skillsPage(context: Context) {
  const { project, db } = context, all = thingsIn(project, ['skill']), draft = list((readFile(project, 'draft/flow.json')?.value as { steps?: unknown } | null)?.steps), releases = thingsIn(project, ['release']), live = project.hasWorkflow ? getLive(db, project.workflowDir).version : '';
  return { live: live || null, steps: draft.filter((s) => (s?.who ?? 'ai') === 'ai').map((s) => ({ id: String(s.id), name: String(s.name ?? ''), skills: list(s.skills).map(String) })),
    skills: [...new Set(all.map((t) => t.id))].map((id) => {
      const versions = all.filter((t) => t.id === id), last = versions.at(-1)!, how = standsOf(context, 'skill', id);
      /** the file is another one than the app wrote last (its log has the print of every write), or than the one a kept version holds */
      const outside = (t: Thing): boolean => { const file = `things/skill/${id}/v${t.version}.json`, wrote = db.prepare("SELECT json_extract(detail, '$.rev') AS rev FROM audit_log WHERE company_id = ? AND target = ? AND action IN ('file.write', 'file.restore') ORDER BY id DESC LIMIT 1").get(project.company, `${project.id}/${file}`) as { rev: string | null } | undefined; return wrote?.rev ? wrote.rev !== readFile(project, file)?.rev : releases.some((r) => holds(r, t) === false); };
      return { id, name: last.name, now: last.version, from: last.spec?.from ?? null, pack: last.spec?.package ?? null, versions: versions.map((t) => ({ version: t.version, text: textOf(t), thai: t.spec?.thai ?? null, why: String(t.why ?? ''), by: String(t.by ?? ''), at: t.at ?? null, job: t.spec?.job ?? null, state: t.state ?? null, outside: outside(t), ...how(t.version, printOf(t)) })),
        steps: draft.flatMap((s) => list(s?.skills).flatMap((r) => { const v = refs(id, String(r)); return v ? [{ id: String(s.id), name: String(s.name ?? ''), version: v }] : []; })),
        inVersions: releases.flatMap((r) => list(r.spec?.pieces).flatMap((p) => { const v = refs(id, String(p?.ref)); const t = v && versions.find((x) => x.version === v); return v ? [{ version: `v${r.version}`, skill: v, ...(t && holds(r, t) === false ? { other: true } : {}) }] : []; })) }; // other: that version keeps the words from before the file was changed
    }) };
}

const slug = (project: Project, base: string): string => { const taken = new Set(thingsIn(project, ['skill', 'tool', 'harness']).map((t) => t.id)); if (!taken.has(base)) return base; let n = 2; while (taken.has(`${base}-${n}`)) n += 1; return `${base}-${n}`; };
/** writes the next version of a thing; the number that lies in Deleted is not given again (projectStore.ts says which one comes next) */
function addVersion(context: Context, user: User, t: { kind: string; id: string; name: string; what?: string; why: string; needs?: string[]; state?: string; spec: object }, least = 1): number {
  for (let n = least, tries = 0; tries < 5; tries++) {
    const path = `things/${t.kind}/${t.id}/v${n}.json`;
    try { saveFile(context, user, { path, base: null, value: { kind: t.kind, id: t.id, version: n, name: t.name, what: t.what ?? '', keeper: user.displayName, needs: t.needs ?? [], notes: [], touches: [], spec: t.spec, parent: n > 1 ? `${t.id}@${n - 1}` : null, at: nowIso(), why: t.why, by: user.displayName, ...(t.state ? { state: t.state } : {}) } }); return n; } catch (error) {
      const next = error instanceof Refusal ? Number((error.more as { next?: number }).next) : 0;
      if (!next || next <= n) throw error;
      n = next;
    }
  }
  throw new Refusal('มีคนทำรุ่นใหม่พร้อมกันหลายคน ลองอีกครั้ง', 409);
}
const setSteps = (context: Context, user: User, change: (s: any) => any): void => { const now = readFile(context.project, 'draft/flow.json'), value = now?.value as { steps?: unknown } | null; if (!now || !value) return; const { formatVersion: _, ...rest } = value as Record<string, unknown>; saveFile(context, user, { path: 'draft/flow.json', base: now.rev, value: { ...rest, steps: list(value.steps).map(change) } }); };

/** id: a skill that is there gets another version; none: a new one. steps: the steps of the draft that read this version from now on; the others stay on the one they have. The same words with other steps make no new version: then these are exactly the steps that read it. job: the job that asked for it */
export function saveSkill(context: Context, user: User, body: { id?: unknown; seen?: unknown; name?: unknown; text?: unknown; why?: unknown; steps?: unknown; job?: unknown; thai?: unknown; approve?: unknown; words?: unknown }) {
  const { project } = context, text = String(body.text ?? '').trim(), had = body.id ? thingsIn(project, ['skill']).filter((t) => t.id === body.id) : [], old = had.at(-1) ?? null, name = String(body.name ?? old?.name ?? '').trim().slice(0, 80);
  if (project.hasWorkflow && !project.made) throw new Refusal('skill ของโปรเจกต์นี้อยู่ในรุ่นของ workflow แก้ที่หน้า Playground แล้วได้รุ่นใหม่', 409);
  if (body.id && !old) throw new Refusal('ไม่พบ skill นี้', 404);
  if (old && body.seen !== undefined && Number(body.seen) !== old.version) throw new Refusal(`${old.by || 'คนอื่น'} ทำรุ่น ${old.version} ของ skill นี้ไปแล้ว เปิดอ่านก่อนแล้วแก้ต่อจากรุ่นนั้น`, 409);
  if (!name) throw new Refusal('ตั้งชื่อ skill ก่อน');
  if (!text) throw new Refusal('เขียนข้อความของ skill ก่อน');
  if ([...text].length > 8000) throw new Refusal('ยาวเกิน 8,000 ตัวอักษร', 413);
  const wanted = Array.isArray(body.steps) ? body.steps.map(String) : null, moved: string[] = [], drafted = String((body.words as { id?: unknown } | undefined)?.id ?? ''), id = old?.id ?? slug(project, /^agent-[a-z0-9-]{1,60}$/.test(drafted) ? drafted : 'my-skill'); // a Skill the agent drafted keeps the id its steps wait for
  const put = (version: number, exact = false) => { if (wanted) setSteps(context, user, (s) => { const has = list(s?.skills), rest = has.filter((r) => refs(id, String(r)) === null), use = wanted.includes(String(s?.id)); if (use) moved.push(String(s.name ?? '')); return use ? { ...s, skills: [...rest, `${id}@${version}`] } : exact && rest.length !== has.length ? { ...s, skills: rest } : s; }); return { id, version, moved }; };
  if (old && textOf(old) === text && old.name === name) {
    const now = skillsPage(context).skills.find((s) => s.id === id)!.steps;
    if (!wanted || (now.length === wanted.length && now.every((s) => wanted.includes(s.id) && s.version === old.version))) throw new Refusal('ข้อความเหมือนรุ่นที่มีอยู่ ยังไม่ได้แก้อะไร');
    return put(old.version, true);
  }
  const why = old ? sentence(body.why, 'บอกก่อนว่าแก้เพราะอะไร คนที่อ่านทีหลังจะได้รู้') : String(body.why ?? '').trim().slice(0, 300) || 'รุ่นแรก', t = body.thai as Record<string, unknown> | undefined, thai = t && typeof t.says === 'string' ? { says: t.says.slice(0, 1000), was: String(t.was ?? '').slice(0, 8000), of: String(t.of ?? text).slice(0, 8000), fine: list(t.fine).map(String).slice(0, 50) } : null;
  const version = addVersion(context, user, { kind: 'skill', id, name, why, spec: { text, ...(typeof body.job === 'string' && body.job ? { job: body.job } : {}), ...(thai ? { thai } : {}), ...(old?.spec?.from ? { from: old.spec.from } : {}) } }, (old?.version ?? 0) + 1), made = put(version);
  if (body.approve === true) { const t = thingsIn(project, ['skill']).find((x) => x.id === id && x.version === version)!; putStand(context, user, 'approve', 'skill', { id, name, version, print: printOf(t) }); }
  return made;
}
/** a person's yes to the newest version of a Skill, or that yes taken back. seen: the version they had before them */
export function standSkill(context: Context, user: User, body: Record<string, unknown>) {
  const versions = thingsIn(context.project, ['skill']).filter((t) => t.id === body.id), last = versions.at(-1); if (!last) throw new Refusal('This Skill is not here any more.', 404, { code: 'skill_gone' });
  return stand(context, user, 'skill', body, { id: last.id, name: last.name, versions: versions.map((t) => ({ version: t.version, print: printOf(t) })), fresh: Number(body.seen) === last.version });
}

// ---------- คลัง ----------

export type { Thing };
export { addVersion, slug };
