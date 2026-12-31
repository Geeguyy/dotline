// A press that the server cannot do yet stays where the preview has it, marked aria-disabled, and says why in one short sentence. Nothing here removes or hides anything.
import { toast } from '../ui/overlays.js';

const TOOL = 'Asking for a tool is not connected to the server yet.', TESTS = 'Tests are not connected to the server yet.', BRAIN = 'The server does not keep this of a note yet.', PROPOSED = 'Saving words of a talk as a note is not connected to the server yet. Write the note under Project Brain.', NAMED = 'The server cannot rename this yet: its title is also what links and steps know it by.', SKILLS = 'Files, and Skills that come as files, are not connected to the server yet.', TALK = 'Renaming a thread is not connected to the server yet.', ONE = 'A project has one thread for now. Delete this one to begin a new one.', RUNS = 'Running a workflow is not connected yet.', SETUP = 'The agent of a thread is set in Platform Admin for now.';
/** an action of the pages → why it is not done. store.js answers every action it does not know with this */
const WHY = [[/^wfRun/, RUNS], [/^wfAskTool/, TOOL], [/^(attachFile|detachFile|missingState|pgAttach|pgUnattach)$/, 'Files are not connected to the server yet.'], [/^pgSetup/, SETUP], [/^pgCompare|^pgRunsAdd/, 'Comparing two answers is not connected yet.'], [/^pgRename/, TALK], [/^pg/, 'This is not connected to the server yet.'], [/^(br|ask|fact)/, BRAIN], [/^(sk|ctxSkill|file)/, SKILLS], [/^(remind)$/, 'Reminders are not connected to the server yet.'], [/./, TESTS]];
export const whyNot = (type) => WHY.find(([re]) => re.test(type))[1];

/** what stands closed: a selector, and why. A control that only opens or looks at something is never in this list */
const FILES = 'Files are not connected to the server yet.', COMPARE = 'Comparing two answers is not connected yet.';
const SHUT = [
  ['#cf-tags', 'The server does not keep tags of a test case yet.'],
  ['#ask-send', TOOL],
  ['[id^="mend-"][id$="-sample"], [id$="-attach"], [data-attach], #ed-file', FILES],
  ['#setup-reset, .tab-b.setup input, .tab-b.setup select', SETUP],
  ['#th-title', TALK],
  ['#new-thread', ONE, true],
  ['#cmp-run, [id^="cmp-keep-"]', COMPARE],
  ['#sv-send, [id^="pc-yes-"], [id^="pc-no-"]', PROPOSED],
  ['#br-title[data-kept]', NAMED],
  ['#nn-type, #br-type, #br-tags, #br-fight-pick, #br-fight-mark', BRAIN],
  ['#br-import, #sk-import, #fl-add', SKILLS],
  ['#kt-run, #kt-all, #kt-save, #kt-remove, #ev-off, #rn-setup', TESTS],
];
/** entries of small menus: the name of the menu, the entry's words, and why. They have no id of their own */
const ENTRY = [
  [/thread/i, /^Rename/, TALK], [/thread/i, /^New thread$/, ONE, true],
];
export const words = { TOOL, TESTS, BRAIN, SKILLS, TALK, RUNS, SETUP };
let talks = () => false; // whether the one thread of the project that is open has talk in it

function mark(el, why) {
  if (el.dataset.why === why) return;
  el.dataset.why = why; el.setAttribute('aria-disabled', 'true'); el.title = why; el.disabled = false; if (el.matches('input, textarea')) el.readOnly = true;
}
function look() {
  for (const [sel, why, whenTalks] of SHUT) if (!whenTalks || talks()) for (const el of document.querySelectorAll(sel)) mark(el, why);
  for (const list of document.querySelectorAll('.pop-list')) for (const [menu, entry, why, whenTalks] of ENTRY) if (menu.test(list.getAttribute('aria-label') ?? '') && (!whenTalks || talks())) for (const el of list.querySelectorAll('[role=option]')) if (entry.test(el.textContent.trim())) mark(el, why);
}
export function watch(hasTalk) {
  talks = hasTalk; look(); new MutationObserver(look).observe(document.body, { childList: true, subtree: true });
  const stop = (e) => { const el = e.target.closest?.('[data-why]'); if (!el) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.type === 'click') toast(el.dataset.why); };
  document.addEventListener('click', stop, true); document.addEventListener('pointerdown', stop, true); document.addEventListener('mousedown', stop, true); document.addEventListener('keydown', (e) => { if (e.target.closest?.('[data-why]') && !['Tab', 'Escape', 'Shift', 'Enter', ' '].includes(e.key)) e.preventDefault(); }, true); document.addEventListener('change', (e) => { if (e.target.closest?.('[data-why]')) e.stopImmediatePropagation(); }, true);
}
