// A Skill as the page shows it: its own Markdown, the sections and rules read from it, and the files it mentions with what became of
// each. Read by the one parser of SKILL.md (start/skillParse.js). Code is named and never run.
import { modeOf } from '../mode.js';
import { usedBy, sectionsOf, latestOf, versionsOf } from '../resources.js';
import { parseSkill } from '../start/skillParse.js';
import { freeId } from '../brain/links.js';
import { newItem, currentOf, textOf, versionAt } from '../brain/versions.js';
import { inScope, mayEdit } from '../brain/scope.js';
import { findFile } from './files.js';

// attached (which file, which version) · missing (or left for later) · code (reference only) · output (the workflow makes it)
export function filesOf(d, p, text) {
  return parseSkill(text).files.map((f) => {
    const said = p.thread?.missing?.find((m) => m.name === f.name);
    const ref = findFile(d, p, f.name) ?? (said?.state === 'attached' && said.as ? findFile(d, p, said.as) : null);
    const state = f.code ? 'code' : ref ? 'attached' : f.output ? 'output' : 'missing';
    return { name: f.name, state, ref, ...(state === 'missing' && said?.state === 'later' ? { later: true } : {}) };
  });
}
export function readSkill(d, p, it, v = null) {
  const text = v == null ? textOf(it) : versionAt(it, v)?.content ?? '';
  const x = parseSkill(text);
  return { name: x.name ?? it.name, purpose: x.description, text, sections: sectionsOf(text).map(({ id, title }) => ({ id, title })), rules: x.constraints, files: filesOf(d, p, text) };
}
// the steps and agents that hold the item, as far as this person may know: this project, and the others of its company
export function usesOf(d, p, kind, id) {
  return usedBy(d, kind, id).filter((u) => !u.project || d.projects[u.project]?.company === p.company);
}
export function skillRows(d, p, { q = '', state, level } = {}) {
  const parts = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Build Workflow builds no tool, so the Skills that Tool Builder works with are not in its list
  const forTools = modeOf(p).tools ? [] : Object.values(d.agentLib ?? {}).filter((a) => a.id === 'toolbuilder').flatMap((a) => a.versions.flatMap((v) => v.skills ?? []));
  return inScope(d, p, ['skill']).filter((it) => it.scope?.level === 'project' || it.scope?.level === 'company' || !forTools.includes(it.id)).map((it) => ({ item: it, purpose: parseSkill(textOf(it)).description, level: it.scope?.level ?? 'platform', state: it.status, version: (currentOf(it) ?? latestOf(it))?.v ?? null, editing: !!it.draft, uses: usesOf(d, p, 'skill', it.id), edit: mayEdit(d, it, p) }))
    .filter((r) => (!state || r.state === state) && (!level || r.level === level) && parts.every((x) => `${r.item.name} ${r.purpose}`.toLowerCase().includes(x)))
    .sort((a, b) => ({ project: 0, company: 1, platform: 2 })[a.level] - ({ project: 0, company: 1, platform: 2 })[b.level] || a.item.name.localeCompare(b.item.name));
}
// a file is used where a step reads its slot, and where a Skill mentions it
export function fileRows(d, p) {
  const g = d.graphs?.[p.graph], skills = inScope(d, p, ['skill']).filter((s) => s.scope?.level !== 'platform');
  return inScope(d, p, ['file']).map((it) => {
    const slots = Object.entries(p.files ?? {}).filter(([, f]) => f?.ref?.startsWith(`file:${it.id}@`)).map(([slot]) => slot);
    const steps = (g?.nodes ?? []).filter((n) => slots.includes(n.file) || n.uses?.some((s) => slots.includes(s))).map((n) => ({ step: n.id, stepName: n.name }));
    const inSkills = skills.filter((s) => filesOf(d, p, textOf(s)).some((f) => f.ref?.id === it.id)).map((s) => ({ skill: s.id, skillName: s.name }));
    return { item: it, version: latestOf(it)?.v ?? null, size: latestOf(it)?.size ?? null, uses: [...steps, ...inSkills] };
  }).sort((a, b) => a.item.name.localeCompare(b.item.name));
}

// ---------- in ----------
// An imported Skill stands as version 1 and is not approved: a person reads it and approves it once.
export function importSkill({ text, fileName, project, by, taken }, at) {
  const body = String(text ?? '').replace(/\r\n?/g, '\n');
  if (!body.trim()) return { error: 'sk.no.empty' };
  if (body.includes('\u0000')) return { error: 'sk.no.notText' };
  const x = parseSkill(body), name = x.name ?? fileName.replace(/\.md$/i, '');
  if (!x.sections.length) return { error: 'sk.no.sections' };
  return { item: { id: freeId(taken, name), kind: 'skill', name, scope: { level: 'project', id: project }, owner: by, status: 'draft', source: { kind: 'file', file: fileName, by, at }, tags: [], versions: [{ v: '1', at, by, change: `Imported from ${fileName}`, content: body, approval: null }] } };
}
export const blankSkill = ({ name, project, by, taken }, at) => newItem({ id: freeId(taken, name), kind: 'skill', name, scope: { level: 'project', id: project }, owner: by, source: { kind: 'person', by, at }, content: `---\nname: ${freeId([], name)}\ndescription: \n---\n\n# ${name}\n\n## Inputs\n- \n\n## Rules\n- \n\n## Steps\n1. \n\n## Output\n` }, at);
export const historyOf = (it) => versionsOf(it).reverse();
