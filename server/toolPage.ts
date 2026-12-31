// Tools as whoever builds a workflow reads them: those of the app, the scripts of the project (local/steps.json) and the systems the admin has connected. Each says what goes in, what comes out, its print and
// its code, and can be tried; every try is kept (tool_tries), with what went in and what came out, without phones and addresses.
import { systemsFor } from './connectors/connectors.ts';
import type { Context } from './context.ts';
import { entriesOf, whyNotAllowed, type Entry } from './local/allow.ts';
import { whyOff } from './local/box.ts';
import { flowOf } from './project.ts';
import { BUILT_IN } from './steps/builtIn.ts';
import { type ToolStep } from './steps/tool.ts';
import { getLive, getVersion } from './versions.ts';

type Sort = 'app' | 'script' | 'system';

/** the steps of the version in use that call it */
function usedIn({ db, project }: Context): Map<string, string[]> {
  const out = new Map<string, string[]>(), live = project.made ? getLive(db, project.workflowDir).version : '';
  if (live) for (const s of flowOf(project, getVersion(project.workflowDir, live)).steps as (ToolStep & { script?: string })[]) { const id = s.kind === 'tool' ? s.tool : s.kind === 'local-script' ? `script:${s.script}` : null; if (id) out.set(id, [...(out.get(id) ?? []), s.name]); }
  return out;
}
export function toolsPage(context: Context) {
  const { db, project } = context, used = usedIn(context), n = new Map((db.prepare('SELECT tool, COUNT(*) AS n, SUM(ok) AS ok, MAX(at) AS at FROM tool_tries WHERE project = ? GROUP BY tool').all(project.id) as { tool: string; n: number; ok: number; at: string }[]).map((r) => [r.tool, { ...r }]));
  const more = (id: string) => ({ tries: n.get(id)?.n ?? 0, passed: n.get(id)?.ok ?? 0, lastTry: n.get(id)?.at ?? null, usedIn: used.get(id) ?? [] }), { entries, wrong } = entriesOf(project);
  return { wrong, tools: [
    ...BUILT_IN.map((t) => ({ id: t.id, sort: 'app' as Sort, name: t.name, what: t.what, in: t.in, out: t.out, sets: t.sets, stops: null as string | null, ...more(t.id) })),
    ...entries.map((e) => ({ id: `script:${e.id}`, sort: 'script' as Sort, name: e.entry?.name ?? e.id, what: e.entry?.about ?? '', in: Object.entries(e.entry?.in ?? {}).map(([id, x]) => ({ id, name: id, kind: x.kind, must: x.or === undefined })), out: e.entry ? outWords(e.entry) : '', sets: '', stops: e.wrong ?? whyOff(context.config) ?? (db.prepare('SELECT 1 FROM local_approvals WHERE project = ? AND entry = ? AND ended_at IS NULL').get(project.id, e.id) ? null : whyNotAllowed(db, project.id, e.id)), ...more(`script:${e.id}`) })),
    ...systemsFor(context, project).map((s) => ({ id: `system:${s.code}`, sort: 'system' as Sort, name: s.name, what: s.about || s.kindName, in: s.takes.map((t) => ({ ...t, kind: 'text', must: true })), out: 'ข้อมูลของแถวหรือของที่อยู่นั้น', sets: '', stops: s.state === 'off' ? 'ผู้ดูแลปิดไว้' : null, ...more(`system:${s.code}`) }))] };
}
const outWords = (e: Entry): string => [e.out.file ? `ไฟล์ ${e.out.file}` : null, e.out.unit ? `${e.out.unit} หนึ่งไฟล์ต่อ${e.units}` : null].filter(Boolean).join(' · ');
