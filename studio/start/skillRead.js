// A SKILL.md on Start New: read in this browser, never run. The refusals, the sample, and what was read of it.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { size } from '../ui/format.js';
import { w } from '../words.js';
import { parseSkill } from './skillParse.js';
import { sampleSkill, sampleSkillName } from '../fixtures/sampleSkill.js';

const skillOf = (fileName, bytes, text) => ({ fileName, size: bytes, text, parsed: parseSkill(text) });
export const theSample = () => skillOf(sampleSkillName, sampleSkill.length, sampleSkill);

// done({ skill }) or done({ error })
export function readSkill(file, done) {
  if (!file) return;
  if (!/\.(md|markdown)$/i.test(file.name)) { done({ error: w('start.skill.notMd') }); return; }
  if (file.size > 512 * 1024) { done({ error: w('start.skill.tooBig') }); return; }
  const r = new FileReader();
  r.onload = () => { const text = String(r.result); done(text.trim() ? { skill: skillOf(file.name, file.size, text) } : { error: w('start.skill.empty') }); };
  r.onerror = () => done({ error: w('start.skill.unread') });
  r.readAsText(file);
}

export function skillReading(skill, { redraw, remove }) {
  const s = skill.parsed;
  const files = s.files.filter((f) => !f.output);
  const fileRow = (f, i) => {
    const set = (state, focus) => { f.state = state; redraw(`sf-${focus}-${i}`); };
    const pick = h('input', { type: 'file', hidden: true, onChange: (e) => { const x = e.target.files[0]; if (x) { f.as = x.name; f.size = x.size; set('attached', 'state'); } } });
    const state = f.state ?? 'missing';
    return h('div', { class: 'mf' },
      h('div', null, h('div', { class: 'nm' }, f.name), h('div', { class: 'why' }, f.code ? w('start.skill.codeNote') : state === 'attached' ? `${f.as} · ${size(f.size)}` : w('start.skill.mentioned'))),
      h('span', { class: `st ${state === 'attached' ? 'ok' : state === 'later' ? 'todo' : 'wait'}`, id: `sf-state-${i}`, tabindex: '-1' }, icon(state === 'attached' ? 'ok' : state === 'later' ? 'later' : 'wait'), w(state === 'attached' ? 'start.skill.attached' : state === 'later' ? 'start.skill.later' : 'start.skill.notAttached')),
      h('div', { class: 'actions' },
        state === 'attached' ? null : btn(w('start.skill.add'), { kind: 'sm', icon: 'attach', onClick: () => pick.click() }),
        state === 'missing' ? btn(w('start.skill.leave'), { kind: 'sm ghost', id: `sf-leave-${i}`, onClick: () => set('later', 'again') }) : null,
        state === 'later' ? btn(w('start.skill.undoLater'), { kind: 'sm ghost', id: `sf-again-${i}`, onClick: () => set('missing', 'leave') }) : null, pick));
  };
  const open = files.filter((f) => (f.state ?? 'missing') !== 'attached').length;
  return [
    h('div', { class: 'sk-h' }, icon('doc', 's20'), h('div', { class: 'grow' }, h('h2', null, s.name || skill.fileName), h('div', { class: 'small muted' }, w('start.skill.read', { file: skill.fileName, size: size(skill.size) }))),
      btn(w('start.skill.remove'), { kind: 'sm ghost', id: 'skill-remove', onClick: remove })),
    h('section', null, h('h3', null, w('start.skill.description')), h('p', { class: 'ink2' }, s.description || '—')),
    h('section', null, h('h3', null, w('start.skill.sections'), h('span', { class: 'count' }, String(s.sections.length))),
      h('div', { class: 'sections' }, s.sections.map((x) => h('span', null, `${x.title} `, h('span', { class: 'muted' }, `· ${w(x.lines === 1 ? 'start.skill.line' : 'start.skill.lines', { n: x.lines })}`))))),
    h('section', null, h('h3', null, w('start.skill.constraints'), h('span', { class: 'count' }, String(s.constraints.length))),
      s.constraints.length ? h('ul', { class: 'cons', style: { margin: 0, padding: 0 } }, s.constraints.map((c) => h('li', null, c.text, c.section ? h('span', { class: 'muted small' }, ` · ${c.section}`) : null))) : h('p', { class: 'muted' }, w('start.skill.noConstraints'))),
    h('section', null, h('h3', null, w('start.skill.files'), h('span', { class: 'count' }, `${open} ${w('start.skill.notAttached').toLowerCase()}`)),
      files.length ? h('div', null, files.map(fileRow)) : h('p', { class: 'muted' }, w('start.skill.noFiles'))),
  ];
}
