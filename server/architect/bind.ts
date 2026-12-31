// After a person registers a made tool, the steps of a draft that waited for it (tool 'wanted:<id>', the spec it was asked with beside it) name the registered version instead: made:<id>@<n>. Code alone
// does it, no AI: what each step reads (with) stays where it was for every input the registered version still has; an input it no longer has is let go and said, one it gained is said as a lack, so that
// nobody takes the draft for more than it is. A version is pinned; there is no latest (CONTRACT-TOOLS.md).
import type { User } from '../auth.ts';
import type { Context } from '../context.ts';
import { companyOf } from '../access.ts';
import { readFile } from '../projectParts.ts';
import { saveFile } from '../projectStore.ts';
import { refOf, refText } from '../made/spec.ts';
import { Refusal } from '../util.ts';
import { factSources, lacksOf, toolsHere, wantedIn } from './draft.ts';
import { registeredOf, type Registered } from './madeHere.ts';

type Item = Record<string, any>;
export type Bound = { step: string; name: string; words: string };

/** the steps with the registered version bound where a step waited for the tool `wanted` (by default the tool's own id); rows: one line for each step that changed */
export function bindRegistered(steps: Item[], made: Registered, wanted = made.id): { steps: Item[]; rows: Bound[] } {
  const ref = refText({ id: made.id, version: made.version }), rows: Bound[] = [];
  const out = steps.map((s) => {
    if (s.tool !== `wanted:${wanted}`) return s;
    const { wanted: _asked, ...rest } = s, was = (s.with ?? {}) as Record<string, string>, ids = made.inputs.map((p) => p.id);
    const gone = Object.keys(was).filter((k) => !ids.includes(k)), added = made.inputs.filter((p) => !(p.id in was)).map((p) => p.id);
    rows.push({ step: String(s.id), name: String(s.name), words: [`ขั้น "${s.name}" ใช้ ${ref} ที่ลงทะเบียนแล้ว`, gone.length ? `ช่อง ${gone.join(', ')} ไม่มีในรุ่นที่ลงทะเบียน จึงไม่ได้ใช้แล้ว` : '', added.length ? `ต้องบอกว่า ${added.join(', ')} มาจากไหน` : ''].filter(Boolean).join(' · ') });
    return { ...rest, tool: ref, with: Object.fromEntries(made.inputs.map((p) => [p.id, was[p.id] ?? ''])) };
  });
  return { steps: out, rows };
}

const bare = (v: unknown): Item => { const { formatVersion: _, ...rest } = (v && typeof v === 'object' ? v : {}) as Item; return rest; };
/** POST /api/architect/bind { tool: 'made:<id>@<n>', wanted?: '<id>' }: the draft of this project names the registered version where it waited for the tool; nothing else of it changes */
export function bindMade(context: Context, user: User, body: Item) {
  const ref = refOf(typeof body.tool === 'string' ? body.tool : ''), wanted = typeof body.wanted === 'string' && /^[a-z0-9][a-z0-9-]{0,39}$/.test(body.wanted) ? body.wanted : ref?.id;
  if (!ref) throw new Refusal('บอกเครื่องมือเป็น made:<รหัส>@<รุ่น>');
  const made = registeredOf(context).find((t) => t.id === ref.id && t.version === ref.version);
  if (!made) throw new Refusal(`${refText(ref)} ยังไม่ได้ลงทะเบียนในบริษัทนี้ หรือถูกปิดใช้แล้ว`, 409);
  const flow = readFile(context.project, 'draft/flow.json'), form = readFile(context.project, 'draft/form.json'), steps: Item[] = Array.isArray(bare(flow?.value).steps) ? bare(flow?.value).steps : [];
  const { steps: next, rows } = bindRegistered(steps, made, wanted);
  if (!rows.length) return { rows, lacks: [], bound: false };
  factSources(next, [...toolsHere(context), ...wantedIn(next)]); // a draft kept before 28 Dec may name a line by the name of the output
  saveFile(context, user, { path: 'draft/flow.json', base: flow?.rev ?? null, value: { ...bare(flow?.value), steps: next } });
  const fields: Item[] = Array.isArray(bare(form?.value).fields) ? bare(form?.value).fields : [];
  return { rows, lacks: lacksOf(next, fields, [...toolsHere(context), ...wantedIn(next)]), bound: true };
}

/** every project of the company whose draft waits for this tool gets the registered version, one after another; for whoever registers (server/made/registry.ts) to call after the press */
export function bindEverywhere(context: Context, user: User, ref: string): { project: string; rows: Bound[] }[] {
  const company = companyOf(context.db, context.project.id);
  return context.projects().filter((p) => p.company === company).flatMap((project) => {
    try { const r = bindMade({ ...context, project }, user, { tool: ref }); return r.bound ? [{ project: project.id, rows: r.rows }] : []; } catch { return []; }
  });
}
