// Which Brain notes a person may read, the note map, and search by words (code only, no AI).
// Reading: one project's Brain (the request's project) or the shared system notes.
// Asking the AI: a scope of all projects, one project, or the system notes. The admin: every project of the company. A builder, in the latest
// app: only the projects they are in now (askingFor), in the scope, the notes, the map, the samples, the answers and their old talks.
// Reading from an AI outside (MCP): every project the person is in, plus the system notes if their role allows.
// Notes are keyed "project/name", so two projects may both have a note called "เวลาทำการ".
import type { User } from './auth.ts';
import { visibleProjects } from './access.ts';
import { listNotes, SYSTEM_DIR, type Note } from './brain.ts';
import { searchNotes, type Hit } from './brainSearch.ts';
import type { AppContext } from './context.ts';
import { can } from './permissions.ts';
import { Refusal } from './util.ts';

export type ScopedNote = Note & { key: string; project: string; projectName: string };

export const SYSTEM = { id: 'system', name: 'ระบบนี้ทำงานอย่างไร' };

function keyed(notes: Note[], project: { id: string; name: string }): ScopedNote[] {
  return notes.map((n) => ({ ...n, key: `${project.id}/${n.name}`, project: project.id, projectName: project.name, links: n.links.map((l) => `${project.id}/${l}`) }));
}

/**
 * The notes this person may read anywhere: each project they are in whose role there may read Brain,
 * and the system notes when one of those roles may read them. Checked here, per project, on every call.
 */
export function notesForPerson(context: AppContext, user: User, projectId?: string): ScopedNote[] {
  const projects = visibleProjects(context.db, user, context.projects()).filter((p) => can(p.role, 'brain.read'));
  const systemAllowed = projects.some((p) => can(p.role, 'brain.system'));
  if (projectId === SYSTEM.id) {
    if (!systemAllowed) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
    return keyed(listNotes(SYSTEM_DIR), SYSTEM);
  }
  const chosen = projects.filter((p) => !projectId || p.id === projectId);
  if (projectId && !chosen.length) throw new Refusal('ไม่พบโปรเจกต์นี้', 404);
  const notes = chosen.flatMap((p) => keyed(listNotes(p.brainDir), p));
  return !projectId && systemAllowed ? [...notes, ...keyed(listNotes(SYSTEM_DIR), SYSTEM)] : notes;
}

/** the one search everything uses: the app's search box, the AI's answers, and an AI outside through MCP */
export function searchScoped(notes: ScopedNote[], text: string): Hit[] {
  return searchNotes(asSearchable(notes), text).hits;
}

/** the search works on keys: a note's name becomes "project/name" */
export const asSearchable = (notes: ScopedNote[]): Note[] => notes.map((n) => ({ ...n, name: n.key }));

export function notesNamed(notes: ScopedNote[], hits: Hit[]): ScopedNote[] {
  return hits.map((h) => notes.find((n) => n.key === h.name)).filter((n): n is ScopedNote => Boolean(n));
}
