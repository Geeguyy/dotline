// What a project lacks: the one list every page counts from. The rules are the page's own (studio/workflow/validate.js) read on the draft as it is kept; the blockers the server finds itself stand in the same list. No AI is asked.
import '../../studio/live/words.js';
import { shape } from '../../studio/live/shape.js';
import { modeOf } from '../../studio/mode.js';
import { w } from '../../studio/words.js';
import { lackRows } from '../../studio/workflow/lacks.js';
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { skillsPage } from '../quality/library.ts';
import { listNotes } from '../brain.ts';
import { notesPage } from '../quality/notes.ts';
import { sha16 } from '../util.ts';
import { missingOf, type Decide, type Missing } from './missing.ts';
import { askOf, type Lang } from './say.ts';

type Item = Record<string, any>;
export type Lacking = { id: string; kind: string; code?: string; step: string | null; field: string | null; text: string; group: 'agent' | 'person' | 'connect'; blocks: boolean; hand?: false; open: { page: string; step?: string; frame?: string; field?: string; note?: string } };
/** what the Architect says beside its steps, as the talk of the project keeps it: what it cannot do, the notes somebody has to write (talk.wants), the questions only a person can answer (talk.decide), and the ids of the rows a person said are not wanted */
/** the words of a draft of a note or a Skill, as the press that approves them names them */
export const approveOf = (content: string): string => `approve:${sha16(content)}`;
export type Said = { /** rows the person answered with this proposal: they are asked no more once it stands */ answered?: string[]; /** what the agent left standing when its rounds were over: by the id of the row, as it read then, and why */ tried?: Record<string, { text: string; why: string }>; cannot?: { what: string; why: string; instead: string }[]; wants?: { name: string; wants: string }[]; decide?: Decide[]; aside?: string[] };
const each = <T>(x: T[] | undefined, id: (y: T) => string): [string, T][] => [...new Map((Array.isArray(x) ? x : []).map((y) => [id(y), y])).entries()];
/** the rows of it, whoever said what since. They are its words and no fact that was checked, so each says whose it is */
export const saidRows = ({ cannot, wants, decide }: Said, steps: Item[] = []): (Lacking & Item)[] => [
  ...each(decide, (q) => `decide:${q.what}`).map(([id, q]) => { const step = q.step ? steps.find((s) => s.id === q.step || String(s.name).trim().toLowerCase() === q.step.trim().toLowerCase())?.id ?? null : null; return { id, kind: 'decide', check: null, step, field: null, group: 'person' as const, blocks: true, by: 'architect', why: q.why, choices: q.choices, advice: q.advice || null, text: q.what, open: { page: 'canvas', ...(step ? { step } : {}) } }; }),
  ...each(wants, (n) => `toWrite:${n.name}`).map(([id, n]) => ({ id, kind: 'toWrite', check: 'context', step: null, field: null, group: 'person' as const, blocks: false, by: 'architect', name: n.name, wants: n.wants, text: w('lk.toWrite', { name: n.name }), open: { page: 'brain', note: n.name } })),
  ...each(cannot, (c) => `cannot:${c.what}`).map(([id, c]) => ({ id, kind: 'cannot', check: 'tools', step: null, field: null, group: 'connect' as const, blocks: false, by: 'architect', what: c.what, why: c.why, instead: c.instead, text: w('lk.cannot', { what: c.what }), open: { page: 'list' } })),
];
/** what stands of it once a proposal is applied: a first draft begins anew, a change adds what it leaves out; what it says again stands again */
export function saidAfter(talk: Said, x: (Said & { first: boolean }) | null | undefined): Said {
  if (!x) return { cannot: talk.cannot, wants: talk.wants, decide: talk.decide, aside: talk.aside }; if (x.first) return { cannot: x.cannot, wants: x.wants, decide: x.decide, aside: [] };
  const done = new Set(x.answered), now = new Set((x.cannot ?? []).map((c) => c.what)); return { cannot: [...(talk.cannot ?? []).filter((c) => !now.has(c.what)), ...(x.cannot ?? [])], wants: talk.wants, decide: done.size ? talk.decide?.filter((q) => !done.has(`decide:${q.what}`)) : talk.decide, aside: (talk.aside ?? []).filter((id) => !now.has(id.replace(/^cannot:/, ''))) };
}
/** x: the project as GET /api/studio/world gives it. found: what the server says of the draft itself. asked: what the agent could not know, a question to a person by the id of its row. drafts: the words of notes and Skills nobody approved yet */
export function lacksOf(context: Context, user: User, x: Item, found: Item[], { asked = {}, drafts = [], said = {}, lang = 'en', tried = {} }: { lang?: Lang; tried?: Said['tried']; asked?: Record<string, string>; drafts?: { kind: string; id: string; name: string; content: string }[]; said?: Said } = {}): (Lacking & Missing)[] {
  // notes and Skills are read only where a step holds one
  const holds = x.draft.steps.some((s: Item) => s.skills?.length || s.notes?.length) || Object.values((x.canvas?.steps ?? {}) as Item).some((s: Item) => s.skill || s.brain?.length);
  const know = { project: x.id, notes: holds ? notesPage(context, user) : null, skills: holds ? skillsPage(context) : null };
  const d = shape({ me: { id: user.id, name: user.displayName }, company: { id: user.companyId, name: '' }, pretend: false, projects: [{ ...x, thread: [], gone: [], lacks: undefined, found }] } as never, null as never, know as never) as Item;
  const nameOf = (id: string | null): string => (d.graphs[d.projects[x.id].graph].nodes as Item[]).find((n) => n.id === id)?.name ?? '';
  // a note is written when there are words under its name: a draft of it, or one that was approved
  const aside = new Set(said.aside), beside = saidRows(said, x.draft.steps).filter((r) => !aside.has(r.id)), written = beside.some((r) => r.kind === 'toWrite') ? new Set([...listNotes(context.project.brainDir), ...drafts.filter((y) => y.kind === 'note' && y.content.trim())].map((n) => n.name.trim().toLowerCase())) : new Set<string>();
  const mine = beside.filter((r) => !(r.kind === 'toWrite' && written.has(r.name.trim().toLowerCase()))).map((r) => (r.kind === 'cannot' && modeOf(d.projects[x.id]).contract ? { ...r, check: 'capabilities' } : r));
  const rows = (lackRows(d, d.projects[x.id]) as (Lacking & Item)[]).map((r) => {
    // a step that holds words nobody approved yet is no broken pin: it waits for a person
    const ref = r.ref ?? r.pin?.ref, words = ref ? drafts.find((y) => y.id === ref.id && y.kind === (ref.kind === 'skill' ? 'skill' : 'note')) : undefined;
    if (words) return { ...r, ref, words: { kind: words.kind === 'skill' ? 'skill' : 'brain', id: words.id }, wordName: words.name, content: words.content, group: 'person', text: `“${nameOf(r.step)}” waits for your approval of the ${words.kind === 'skill' ? 'Skill' : 'note'} “${words.name}”.` };
    return r.group === 'agent' && Object.hasOwn(asked, r.id) ? { ...r, group: 'person', text: asked[r.id] } : r.group === 'agent' && tried[r.id]?.text === r.text ? { ...r, why: tried[r.id].why } : r;
  }) as Lacking[];
  const members = rows.some((r) => r.kind === 'noApprover') ? context.db.prepare('SELECT u.id, u.display_name AS name FROM project_members AS m JOIN users AS u ON u.id = m.user_id WHERE m.project_id = ? AND u.id <> ? ORDER BY u.id').all(x.id, user.id) as { id: number; name: string }[] : [];
  // whoever answers reads what is asked, why, and the choices in their own language
  const forPerson = (r: Lacking & Item): Lacking => ({ ...r, ...askOf(r, lang, { name: nameOf(r.step), asked: Object.hasOwn(asked, r.id), members, approve: r.words && r.content?.trim() ? approveOf(r.content) : null }) });
  const outside = modeOf(d.projects[x.id]).contract;
  return [...rows.filter((r) => r.group !== 'connect'), ...mine, ...rows.filter((r) => r.group === 'connect')].map((r) => missingOf(r.group === 'person' ? forPerson(r) : r, outside));
}
