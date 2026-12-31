// The addresses M5 brings: the comparison of three ways, the cases held back, notes with their versions, what an AI proposes, the measures, the answers of wishes, the Architect, the shared library.
import type { Route } from '../routes.ts';
import { bindMade } from '../architect/bind.ts';
import { applyChange, changeDraft, discardChange, draftWorkflow, mendLack, testChange, undoChange } from '../architect/studio.ts';
import { projectRun, projectRuns } from '../appAgents/trace.ts';
import { progress, stopTeam } from '../architect/team.ts';
import { toEnglish } from '../architect/english.ts';
import { layChosen } from '../architect/change.ts';
import { markImportant } from '../engineer.ts';
import { saveSkill, standSkill, skillsPage } from '../quality/library.ts';
import { approving } from '../studio/words.ts';
import { findNote, notesPage, saveNote, standNote } from '../quality/notes.ts';

const here = { latestOnly: true } as const, runs = { latestOnly: true, needsWorkflow: true } as const;
export const M5_ROUTES: Route[] = [
  // ----- three ways, the same cases -----
  { method: 'POST', path: '/api/evals/important', ...runs, needs: 'workflow.edit', handle: (c, r) => markImportant(c, r.user, r.body) },
  // ----- knowledge -----
  { method: 'GET', path: '/api/notes', ...here, needs: 'brain.read', handle: (c, r) => notesPage(c, r.user) },
  { method: 'POST', path: '/api/notes', ...here, needs: 'workflow.edit', handle: (c, r) => approving(c, 'note', r.body, () => saveNote(c, r.user, r.body)) },
  { method: 'POST', path: '/api/notes/stand', ...here, needs: 'workflow.edit', handle: (c, r) => standNote(c, r.user, r.body) },
  { method: 'POST', path: '/api/notes/find', ...here, needs: 'brain.read', handle: (c, r) => findNote(c, r.body) },
  // ----- skills with versions, what projects of a company share -----
  { method: 'GET', path: '/api/project-skills', ...here, needs: 'engineer.read', handle: (c) => skillsPage(c) },
  { method: 'POST', path: '/api/project-skills', ...here, needs: 'workflow.edit', handle: (c, r) => approving(c, 'skill', r.body, () => saveSkill(c, r.user, r.body)) },
  { method: 'POST', path: '/api/project-skills/stand', ...here, needs: 'workflow.edit', handle: (c, r) => standSkill(c, r.user, r.body) },
  // ----- how good it is, and what people asked for -----
  // ----- the Architect -----
  { method: 'POST', path: '/api/architect/draft', ...here, needs: 'workflow.edit', handle: (c, r) => draftWorkflow(c, r.user, r.body) },
  // a made tool that was registered takes the place of the step that waited for it, by code (architect/bind.ts)
  { method: 'POST', path: '/api/architect/bind', ...here, needs: 'workflow.edit', handle: (c, r) => bindMade(c, r.user, r.body) },
  { method: 'GET', path: '/api/architect/progress', ...here, needs: 'workflow.edit', handle: (c, r) => progress(c, r.user) },
  { method: 'POST', path: '/api/architect/stop', ...here, needs: 'workflow.edit', handle: (c, r) => stopTeam(c, r.user) },
  { method: 'POST', path: '/api/architect/change', ...here, needs: 'workflow.edit', handle: (c, r) => changeDraft(c, r.user, r.body) },
  { method: 'GET', path: '/api/architect/runs', ...here, needs: 'workflow.edit', handle: (c) => projectRuns(c.db, c.project.id) },
  { method: 'GET', path: '/api/architect/runs/:id', ...here, needs: 'workflow.edit', handle: (c, r) => projectRun(c.db, r.params.id, c.project.id) },
  { method: 'POST', path: '/api/architect/apply', ...here, needs: 'workflow.edit', handle: (c, r) => applyChange(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/undo', ...here, needs: 'workflow.edit', handle: (c, r) => undoChange(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/discard', ...here, needs: 'workflow.edit', handle: (c, r) => discardChange(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/test', ...here, needs: 'workflow.edit', handle: (c, r) => testChange(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/mend', ...here, needs: 'workflow.edit', handle: (c, r) => mendLack(c, r.user, r.body) },
  { method: 'POST', path: '/api/architect/lay', ...here, needs: 'workflow.edit', handle: (c, r) => layChosen(c, r.body) },
  { method: 'POST', path: '/api/architect/english', ...here, needs: 'workflow.edit', handle: (c, r) => toEnglish(c, r.user, r.body) },
];
