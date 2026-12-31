// Compare (p06A, p06B): two setups side by side, the same words, Run both; each answer with its numbers, and what differs in
// the settings. It compares answers of the agent, never test results of the workflow (Testing is another checkpoint).
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { dur } from '../ui/format.js';
import { dispatch, data, writeSilent } from '../store.js';
import { w } from '../words.js';
import { canEdit } from '../model.js';
import { MODELS } from '../fixtures/agents.js';
import { effectiveSetup, totals } from './rows.js';
import { compareRuns, historyOf, differingQuestions } from './engine.js';
import { askable } from './script.js';
import { startPrompts } from './page.js';
import { richText, fmtTokens, costText } from './chat.js';

export function compareView(cx, t) {
  const { d, p } = cx;
  const base = effectiveSetup(d, p, t);
  const lib = d.agentLib[base.agent];
  const other = lib.versions.find((v) => v.state === 'approved' && v.v !== base.version)?.v ?? base.version;
  const c = t.compare ?? { a: { agent: base.agent, version: base.version, budget: base.budget }, b: { agent: base.agent, version: other, budget: lib.versions.find((v) => v.v === other).budget }, text: [...historyOf(t)].reverse().find((m) => m.who !== 'agent')?.text ?? '', runs: null };
  const save = (patch) => dispatch('pgCompare', { thread: t.id, compare: { ...c, ...patch } });
  const editable = canEdit(d, p);
  const side = (key) => {
    const s = c[key];
    const vo = lib.versions.find((v) => v.v === s.version);
    return h('div', { class: 'cmp-set', 'aria-labelledby': `cmp-${key}-h` },
      h('h3', { id: `cmp-${key}-h` }, key.toUpperCase(), h('span', { class: 'muted small' }, key === 'a' ? ` · ${w('pg.cmp.thisSetup')}` : '')),
      h('label', { class: 'small', for: `cmp-${key}-v` }, w('pg.set.version')),
      h('select', { class: 'select', id: `cmp-${key}-v`, disabled: !editable, onChange: (e) => save({ [key]: { ...s, version: e.target.value, budget: lib.versions.find((v) => v.v === e.target.value).budget }, runs: null }) },
        lib.versions.map((v) => h('option', { value: v.v, selected: v.v === s.version, disabled: v.state !== 'approved' }, `${lib.name} ${v.v}${v.state !== 'approved' ? ` · ${v.stand?.word ?? w('pg.set.candidate')}` : ''}`))),
      h('label', { class: 'small', for: `cmp-${key}-b` }, w('pg.set.b.tokens')),
      h('input', { class: 'input num', type: 'number', id: `cmp-${key}-b`, min: '1', step: '1000', value: String(s.budget.tokens), disabled: !editable, onChange: (e) => { const v = Number(e.target.value); if (v > 0) save({ [key]: { ...s, budget: { ...s.budget, tokens: v } }, runs: null }); } }),
      h('p', { class: 'tiny muted' }, `${MODELS[vo.model].name} · ${w('pg.cmp.tools', { n: vo.tools.length })} · ${w('pg.cmp.ctx', { n: base.context.length })}`));
  };
  const diffs = [];
  if (c.a.version !== c.b.version) diffs.push(w('pg.cmp.dVersion', { a: c.a.version, b: c.b.version }));
  if (c.a.budget.tokens !== c.b.budget.tokens) diffs.push(w('pg.cmp.dBudget', { a: fmtTokens(c.a.budget.tokens), b: fmtTokens(c.b.budget.tokens) }));
  const va = lib.versions.find((v) => v.v === c.a.version);
  const vb = lib.versions.find((v) => v.v === c.b.version);
  const onlyA = va.tools.filter((x) => !vb.tools.includes(x));
  const onlyB = vb.tools.filter((x) => !va.tools.includes(x));
  if (onlyA.length || onlyB.length) diffs.push(w('pg.cmp.dTools', { a: onlyA.join(', ') || '—', b: onlyB.join(', ') || '—' }));
  if (va.skills.join() !== vb.skills.join()) diffs.push(w('pg.cmp.dSkills', { a: va.skills.join(', '), b: vb.skills.join(', ') }));

  const runs = c.runs ? c.runs.map((id) => d.agentRuns.find((r) => r.id === id)).filter(Boolean) : null;
  const out = (r, key) => {
    if (!r) return h('div', { class: 'cmp-out empty small muted' }, w('pg.cmp.notYet'));
    const tt = totals(r);
    return h('div', { class: 'cmp-out', id: `cmp-out-${key}` },
      h('div', { class: 'meta small' }, h('b', null, `${r.agentName} ${r.version}`), h('span', { class: 'tag' }, w('pg.simulated'))),
      r.error ? h('div', { class: `msg-err ${r.error.kind}` }, h('div', { class: 'e-what' }, icon('warn', 's16'), h('b', null, r.error.what)), h('div', { class: 'e-why' }, r.error.why), h('div', { class: 'e-todo' }, r.error.todo)) : null,
      h('div', { class: 'text' }, richText(r.answer, cx)),
      h('div', { class: 'foot' }, h('span', null, icon('clock', 's16'), dur(tt.ms)), h('span', null, w('pg.tokens', { n: fmtTokens(tt.tokens) })), h('span', null, costText(tt.costUsd)),
        h('button', { type: 'button', class: 'btn sm', onClick: () => cx.openRun(r.id) }, w('pg.runInfo'))),
      editable ? btn(w('pg.cmp.keep', { k: key.toUpperCase() }), { kind: 'sm', id: `cmp-keep-${key}`, onClick: () => {
        const s = c[key];
        const own = effectiveSetup(d, p, { ...t, setup: null });
        const patch = { agent: s.agent, version: s.version, budget: s.budget };
        dispatch('pgSetup', { thread: t.id, patch });
        if (s.version === own.version && JSON.stringify(s.budget) === JSON.stringify(own.budget)) dispatch('pgSetupReset', { thread: t.id });
        cx.kept?.(key);
      } }) : null);
  };
  // questions of this project whose answers differ between A and B, worked out from the two setups now
  const asked = [...new Set([...startPrompts(d, p), ...askable(p), ...historyOf(t).filter((m) => m.who !== 'agent' && m.text.length < 90).map((m) => m.text)])];
  const differ = differingQuestions(t.id, [c.a, c.b], asked).slice(0, 3);
  const runWith = (text) => {
    const rs = compareRuns({ thread: t.id, text, sides: [c.a, c.b] });
    dispatch('pgRunsAdd', { runs: rs });
    save({ text, runs: rs.map((r) => r.id) });
  };
  const same = runs?.length === 2 && runs[0].answer === runs[1].answer && JSON.stringify(runs[0].error?.what) === JSON.stringify(runs[1].error?.what);
  // the words are kept without drawing again, so a press right after typing is never lost
  const words = h('textarea', { class: 'textarea', id: 'cmp-text', rows: 2, value: c.text, 'aria-label': w('pg.cmp.words'), disabled: !editable, onInput: (e) => { const v = e.target.value; writeSilent((dd) => { dd.threads[t.id].compare = { ...c, text: v }; }); } });
  return h('section', { class: 'pg-chat cmp', 'aria-label': w('pg.cmp.title') },
    h('div', { class: 'pg-bar' }, h('b', null, w('pg.cmp.title')), h('span', { class: 'grow' }), h('span', { class: 'small muted' }, w('pg.cmp.not'))),
    h('div', { class: 'pg-msgs' }, h('div', { class: 'cmp-wrap' },
      h('div', { class: 'cmp-grid' }, side('a'), side('b')),
      h('p', { class: 'small cmp-diff', id: 'cmp-diff' }, icon('diff', 's16'), diffs.length ? w('pg.cmp.differs', { what: diffs.join(' · ') }) : w('pg.cmp.same')),
      h('div', { class: 'cmp-words' }, h('label', { class: 'small', for: 'cmp-text' }, w('pg.cmp.words')), words,
        h('div', { class: 'actions' }, btn(w('pg.cmp.run'), { kind: 'primary', icon: 'columns', id: 'cmp-run', disabled: !editable, onClick: () => {
          const text = document.getElementById('cmp-text').value.trim();
          if (text) runWith(text);
        } }), h('span', { class: 'tiny muted' }, w('pg.cmp.runHint')))),
      h('div', { class: 'cmp-ask' }, h('span', { class: 'small muted' }, differ.length ? w('pg.cmp.differAsk') : w('pg.cmp.differNone')),
        differ.length ? h('ul', { class: 'prompts', id: 'cmp-differ' }, differ.map((q, i) => h('li', null, h('button', { type: 'button', class: 'prompt', id: `cmp-q-${i}`, disabled: !editable, onClick: () => runWith(q) }, icon('columns', 's16'), h('span', null, q), icon('next', 's16'))))) : null),
      same ? h('p', { class: 'cmp-same', id: 'cmp-same', role: 'status' }, icon('check', 's16'), h('b', null, w('pg.cmp.sameAnswer')), ' ', w('pg.cmp.sameWhy')) : null,
      h('div', { class: 'cmp-grid outs' }, out(runs?.[0], 'a'), out(runs?.[1], 'b')))));
}
export { data };
