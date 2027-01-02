// Start New. Screen 1 (choose.js) asks what to build; screen 2, here, takes the words, a SKILL.md or nothing, and makes the project.
// The mode and the workspace are read from the address. Build App has no composer: its card opens a page to read (appInfo.js).
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn, field } from '../ui/parts.js';
import { popover, pickList } from '../ui/overlays.js';
import { dispatch, data } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import { projectsOf } from '../model.js';
import { adminWay } from '../live/agentParts.js';
import { answerer, chooser } from '../live/chooser.js';
import { renderChoose } from './choose.js';
import { renderAppInfo } from './appInfo.js';
import { holdSetup, letSetup } from './leave.js';
import { readSkill, skillReading, theSample } from './skillRead.js';
import { filesOf, stateOf, tooLong, wrongName } from './skillFiles.js';
import { blank, hasWords, readDraft, keepDraft, suggestName, untitledName } from './kept.js';

const SUBMIT = /Mac|iPhone|iPad/.test(navigator.platform) ? '⌘ Enter' : 'Ctrl Enter';
let sending = false; // the live app is making the project now
let flaws = { at: null }; // what was refused on this page: { name, prompt, skill }; gone when the page is left

export function renderNew(ctx) {
  const { d, route } = ctx;
  const { company, mode, sub } = route;
  if (!mode) { flaws = { at: null }; return renderChoose(ctx); }
  if (mode === 'app') return renderAppInfo(ctx);
  const word = (k, v) => w(`start.${mode}.${k}`, v);
  const at = `${company}/${mode}`;
  if (flaws.at !== at || !document.querySelector('#main .start-build')) flaws = { at };
  const co = d.companies.find((c) => c.id === company);
  const people = Object.values(d.people).filter((p) => p.companies.includes(company));
  const draft = readDraft(company, mode);
  if (!people.some((p) => p.id === draft.owner)) draft.owner = null;
  if (!people.some((p) => p.id === draft.reviewer)) draft.reviewer = '';
  const asksFile = sub === 'skill' && !draft.skill;

  const page = h('div', { class: 'start start-build' });
  const redraw = (focusId) => { keep(); if (!page.isConnected) return; const fresh = renderNew(ctx); page.replaceWith(fresh); if (focusId) document.getElementById(focusId)?.focus({ preventScroll: focusId === 'skill-start' }); };

  // --- the name: optional, filled in from the words until a person types one ---
  const nameIn = h('input', { class: 'input', id: 'new-name', maxlength: 80, autocomplete: 'off', 'aria-invalid': flaws.name ? 'true' : 'false', 'aria-describedby': flaws.name ? 'new-name-err' : null,
    onInput: (e) => {
      draft.name = e.target.value; draft.nameTouched = !!draft.name.trim();
      hint(); keep();
      if (flaws.name) { flaws.name = null; redraw('new-name'); }
    } });
  const hint = () => { nameIn.placeholder = suggestName(draft, company) || word('namePh'); };
  const autoName = () => { if (!draft.nameTouched) nameIn.value = suggestName(draft, company); hint(); };
  nameIn.value = draft.nameTouched ? draft.name : '';
  autoName();

  const kept = h('span', { id: 'new-kept' }, w('start.kept'), ' ', h('button', { type: 'button', class: 'link-btn', id: 'new-clear', onClick: () => { Object.assign(draft, blank()); flaws = { at }; redraw(asksFile ? 'skill-choose' : 'new-prompt'); } }, w('start.clear')));
  const keep = () => { keepDraft(company, mode, draft); kept.hidden = !hasWords(draft); };
  kept.hidden = !hasWords(draft);

  // --- making the project; via: prompt, skill or blank ---
  const create = async (via) => {
    if (sending) return;
    const name = draft.nameTouched ? draft.name.trim() : (via === 'blank' ? '' : suggestName(draft, company)) || untitledName(company, mode);
    flaws = { at };
    if (name.length < 3 || name.length > 60) flaws.name = w('start.err.name');
    else if (projectsOf(d, company).some((p) => p.name.toLowerCase() === name.toLowerCase())) flaws.name = w('start.err.nameTaken', { company: co.name });
    const long = via === 'skill' ? wrongName(draft.skill) ?? tooLong(filesOf(draft.skill)) : null; if (long) flaws.skill = long; // one kept in this browser from before
    if (via === 'prompt' && asksFile) flaws.skill = w('start.err.skill');
    else if (via === 'prompt' && draft.prompt.trim().length < 20) flaws.prompt = w('start.err.prompt');
    if (flaws.name || flaws.prompt || flaws.skill) { redraw(flaws.name ? 'new-name' : flaws.prompt ? 'new-prompt' : long ? 'skill-start' : 'skill-choose'); return; }

    const id = `${name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'project'}-${(data().seq + 1).toString(36)}`;
    let answer = '', goal = '', missing = [], said = '';
    if (via === 'prompt') {
      said = goal = draft.prompt.trim();
      answer = word('answer', { quote: goal.length > 140 ? `${goal.slice(0, 137)}…` : goal });
    } else if (via === 'skill') {
      const s = draft.skill.parsed;
      const files = s.files.filter((f) => !f.output);
      missing = files.map((f) => ({ name: f.name, why: f.code ? w('start.skill.codeNote') : w('start.skill.mentioned'), state: stateOf(f), as: f.as, size: f.size }));
      const open = missing.filter((m) => m.state !== 'attached');
      goal = s.description || '';
      said = ''; // the store has the words
      answer = word('answerSkill', { name: draft.skill.fileName, sections: s.sections.length, constraints: s.constraints.length, files: files.length,
        missingLine: open.length ? w('start.answer.missing', { n: open.length, list: open.map((m) => m.name).join(', ') }) : w('start.answer.allThere') });
    }
    // words that did not go into this project stay for the next one
    const left = via === 'prompt' ? blank() : via === 'skill' ? { ...blank(), prompt: draft.prompt } : { ...draft, name: '', nameTouched: false };
    const out = dispatch('createProject', { id, mode, company, name, goal, via, prompt: said, skill: via === 'skill' ? draft.skill : null, owner: draft.owner ?? d.me, reviewer: draft.reviewer || null, missing, answer, ai: draft.ai });
    let to = id;
    if (out?.then) { // the live app: the server makes it, or says why not; the words stay until it is made
      const again = () => window.dispatchEvent(new Event('studio:redraw')); let gone = false; keep(); sending = true; if (via !== 'blank') holdSetup({ hash: location.hash, company, made: out, gone: () => { gone = true; sending = false; keepDraft(company, mode, left); } }); again();
      try { to = (await out).id; } catch (e) { if (gone) return; letSetup(); sending = false; flaws = { at, prompt: e.message }; again(); return; } if (gone) return; letSetup(); sending = false;
    }
    keepDraft(company, mode, left);
    go(via === 'blank' ? url.wf(company, to) : url.page(company, to, 'start'));
  };
  const submit = () => create(draft.skill ? 'skill' : 'prompt');

  // --- the composer: words, or the place for a file, or the Skill that was read ---
  const took = ({ skill, error }) => {
    if (!page.isConnected) return;
    flaws = { at, skill: error };
    if (skill) draft.skill = skill;
    redraw(error ? 'skill-choose' : 'skill-start');
  };
  const file = h('input', { type: 'file', accept: '.md,text/markdown', hidden: true, onChange: (e) => { const f = e.target.files[0]; e.target.value = ''; readSkill(f, took); } });
  const words = () => {
    const ta = h('textarea', { id: 'new-prompt', rows: 4, placeholder: word('promptPh'), 'aria-label': word('title'), 'aria-invalid': flaws.prompt ? 'true' : 'false', 'aria-describedby': flaws.prompt ? 'new-prompt-err' : null,
      onInput: (e) => {
        draft.prompt = e.target.value; autoName(); keep();
        if (flaws.prompt && draft.prompt.trim().length >= 20) { flaws.prompt = null; ta.setAttribute('aria-invalid', 'false'); page.querySelector('#new-prompt-err')?.remove(); }
      } });
    ta.value = draft.prompt;
    return ta;
  };
  const menu = h('button', { type: 'button', class: 'btn icon-only', id: 'new-more', 'aria-haspopup': 'listbox', 'aria-expanded': 'false', 'aria-label': w('start.more'), title: w('start.more'), onClick: (e) => {
    const el = pickList({ label: w('start.more'), items: [
      draft.skill ? null : { id: 'sample', text: w('start.sample'), sub: w('start.sampleWhy'), icon: 'book' },
      { id: 'adv', text: w('start.advanced'), sub: w('start.advancedWhy'), icon: 'settings', on: draft.advOpen },
    ].filter(Boolean), onPick: (i) => {
      if (i.id === 'sample') { took({ skill: theSample() }); return; }
      draft.advOpen = !draft.advOpen; redraw(draft.advOpen ? 'new-owner' : 'new-more');
    } });
    popover(e.currentTarget, el); el.focusFirst();
  } }, icon('plus'));
  const removeSkill = () => {
    draft.skill = null; flaws = { at };
    if (sub !== 'skill') { redraw('new-prompt'); return; }
    keep(); go(url.new(company, mode), { replace: true });
  };
  const chooseBtn = (kind, ic) => btn(asksFile ? w('start.skill.choose') : w('start.skill.import'), { kind, icon: ic, id: 'skill-choose', onClick: () => file.click() });
  const hasFiles = (e) => [...(e.dataTransfer?.types ?? [])].includes('Files');
  const composer = h('div', { class: `composer ${draft.skill ? 'skill' : ''}`,
    onDragover: (e) => { if (hasFiles(e) && !draft.skill) { e.preventDefault(); composer.classList.add('over'); } },
    onDragleave: (e) => { if (!composer.contains(e.relatedTarget)) composer.classList.remove('over'); },
    onDrop: (e) => { if (!hasFiles(e) || draft.skill) return; e.preventDefault(); composer.classList.remove('over'); readSkill(e.dataTransfer.files[0], took); } },
    draft.skill ? skillReading(draft.skill, { redraw, remove: removeSkill }) : asksFile ? h('p', { class: 'start-drop ink2' }, w('start.skill.drop')) : words(),
    h('div', { class: 'bar' }, menu,
      draft.skill ? null : asksFile ? h('a', { class: 'btn', id: 'new-describe', href: url.new(company, mode) }, w('start.skill.describe')) : chooseBtn('', 'doc'),
      h('span', { class: 'grow' }),
      asksFile ? chooseBtn('primary', 'upload') : [chooser(d, { id: 'new-who', choice: draft.ai, onPick: async (c) => { draft.ai = c; flaws = { at }; setTimeout(() => redraw('new-who')); return null; } }), h('span', { class: 'small muted keys' }, SUBMIT), btn(word('create'), { kind: 'primary', id: draft.skill ? 'skill-start' : 'new-start', disabled: sending, onClick: submit })]),
    draft.skill ? null : file);

  const err = (id, text) => (text ? h('div', { class: 'err', id, role: 'alert' }, icon('warn'), text) : null);
  const agent = d.agents.architect, who = d.live ? answerer(d, draft.ai) : null;
  const adv = draft.advOpen ? h('section', { class: 'adv', id: 'new-adv', 'aria-labelledby': 'new-adv-t' }, h('h2', { id: 'new-adv-t' }, w('start.advanced')),
    h('div', { class: 'grid2' },
      field({ id: 'new-owner', label: w('start.owner'), control: h('select', { class: 'select', id: 'new-owner', onChange: (e) => { draft.owner = e.target.value === d.me ? null : e.target.value; keep(); } }, people.map((p) => h('option', { value: p.id, selected: p.id === (draft.owner ?? d.me) }, `${p.name}${p.id === d.me ? ` (${w('shell.you')})` : ''}`))) }),
      field({ id: 'new-reviewer', label: w('start.reviewer'), control: h('select', { class: 'select', id: 'new-reviewer', onChange: (e) => { draft.reviewer = e.target.value; keep(); } }, h('option', { value: '' }, w('start.noReviewer')), people.filter((p) => p.id !== d.me).map((p) => h('option', { value: p.id, selected: p.id === draft.reviewer }, `${p.name} · ${p.title}`))) }),
      field({ id: 'new-agent', label: w('start.agent'), help: agent.approvedBy ? w('start.agentNote', { name: d.people[agent.approvedBy].name }) : agent.stand ? [agent.stand.why, ' ', adminWay(d)] : w('pg.set.liveBy'), control: h('input', { class: 'input', id: 'new-agent', value: `${agent.name} ${agent.version} · ${agent.stand?.short ?? agent.from}`, readonly: true }) }),
      field({ id: 'new-vis', label: w('start.visibility'), control: h('input', { class: 'input', id: 'new-vis', value: w('start.visibilityValue'), readonly: true }) }))) : null;

  page.append(...[
    h('div', { class: 'start-back' }, h('a', { class: 'icon-btn', id: 'new-back', href: url.new(company), 'aria-label': w('start.back'), title: w('start.back') }, icon('chevLeft')), h('b', null, w(`mode.${mode}`))),
    h('h1', { tabindex: '-1' }, word('title')),
    h('p', { class: 'start-lead' }, w('start.lead')),
    h('div', { class: 'field start-name' }, h('label', { for: 'new-name' }, w('start.name')), nameIn, err('new-name-err', flaws.name)),
    composer,
    who && !who.ready && !flaws.prompt ? h('div', { class: 'err', id: 'new-ai', role: 'status' }, icon('warn'), `${who.why} Your words are kept here.`) : null, err('new-prompt-err', flaws.prompt), err('new-skill-err', flaws.skill),
    h('div', { class: 'start-meta' }, h('span', { id: 'new-where' }, w('start.where', { company: co.name })), kept),
    adv,
    h('button', { type: 'button', class: 'btn ghost start-blank', id: 'new-blank', onClick: () => create('blank') }, word('blank')),
  ].filter(Boolean));
  page.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.repeat) { e.preventDefault(); submit(); } });
  // arriving here, the words are what is asked for
  page.restore = () => { const ta = page.querySelector('#new-prompt'); ta?.focus({ preventScroll: true }); return !!ta; };
  return page;
}
