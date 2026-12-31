// What is written on Start New is kept per workspace and per mode (in the preview's state) until it is created or cleared: a reload or
// a walk elsewhere loses nothing, and words for a workflow never appear under an app.
import { data, ui, setUi } from '../store.js';
import { MODES, DEFAULT_MODE } from '../mode.js';
import { projectsOf } from '../model.js';
import { w } from '../words.js';

export const blank = () => ({ name: '', nameTouched: false, prompt: '', owner: null, reviewer: '', skill: null, advOpen: false, ai: null }); // ai: who answers in the project, when somebody chose (live/chooser.js)
export const hasWords = (x) => !!(x.prompt.trim() || x.skill || x.nameTouched);
const isEmpty = (x) => !hasWords(x) && !x.owner && !x.reviewer && !x.advOpen && !x.ai;

// the shape before the two screens held one draft per workspace, with its mode inside: taken over once
function takeOver() {
  const old = ui().newDraft;
  if (!old) return;
  const all = { ...(ui().startDraft ?? {}) };
  for (const [company, { build, target, errors, skillError, ...x }] of Object.entries(old)) {
    const mode = MODES[build] ? build : DEFAULT_MODE;
    const kept = { ...blank(), ...x, owner: x.owner === data().me ? null : x.owner };
    if (!isEmpty(kept) && !all[company]?.[mode]) all[company] = { ...all[company], [mode]: kept };
  }
  setUi({ newDraft: undefined, startDraft: all }, { silent: true });
}

export function readDraft(company, mode) {
  takeOver();
  return { ...blank(), ...(ui().startDraft?.[company]?.[mode] ?? {}) };
}

export function keepDraft(company, mode, draft) {
  const mine = { ...(ui().startDraft?.[company] ?? {}) };
  if (isEmpty(draft)) delete mine[mode]; else mine[mode] = { ...draft };
  setUi({ startDraft: { ...(ui().startDraft ?? {}), [company]: mine } }, { silent: true });
}

// ---------- the name a project gets when none is typed ----------
const title = (s) => s.charAt(0).toUpperCase() + s.slice(1);
function free(base, company) {
  const taken = new Set(projectsOf(data(), company).map((p) => p.name.toLowerCase()));
  let name = base, n = 2;
  while (taken.has(name.toLowerCase())) name = `${base} ${n++}`;
  return name;
}
export function suggestName(draft, company) {
  let base = '';
  if (draft.skill) base = title((draft.skill.parsed?.name || '').replace(/[-_]+/g, ' '));
  else if (draft.prompt.trim()) base = title(draft.prompt.trim().replace(/[.,;:!?].*$/s, '').split(/\s+/).slice(0, 5).join(' '));
  base = base.slice(0, 48).trim();
  return base.length < 3 ? '' : free(base, company);
}
export const untitledName = (company, mode) => free(w(`start.${mode}.untitled`), company);
