// The dialog before a set comes into use, forward or back: what changes, what was checked, what it does; then one press. The server decides; its refusal is shown here and nothing has changed.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { change, w } from '../words.js';
import { changesOf, labResult, problemsOf } from '../model.js';
import { at, btn, dialog, note } from '../ui/parts.js';

const table = (rows, told) => h('div', { class: 'table-wrap' }, h('table', { class: 'table grid wrap' }, h('thead', null, h('tr', null, [w('act.what'), w('act.was'), w('act.will'), w('act.check')].map((x) => h('th', { scope: 'col' }, x)))),
  h('tbody', null, rows.length ? rows.map((c) => { const [tone, said] = told(c); return h('tr', null, h('th', { scope: 'row' }, c.what), h('td', { class: 'muted' }, c.was || '—'), h('td', null, h('strong', null, c.now || '—'), c.stops ? h('div', { class: 'small bad-t' }, c.stops) : null), h('td', null, h('span', { class: `sig ${tone}` }, h('i', { class: `dot ${tone}`, 'aria-hidden': 'true' }), said))); }) : h('tr', null, h('td', { colspan: '4', class: 'muted' }, w('act.none'))))));
const sets = (from, to) => h('p', { class: 'ink2' }, w('act.from', { a: w('ov.setN', { n: from }), b: to }));
const check = (ok, name, said) => h('li', null, h('span', { class: `st ${ok === true ? 'ok' : ok === false ? 'block' : ok === 'wait' ? 'wait' : 'todo'}` }, icon(ok === true ? 'ok' : ok === false ? 'block' : ok === 'wait' ? 'warn' : 'todo')), h('span', { class: 'grow' }, h('strong', null, name), ' ', h('span', { class: 'ink2' }, said)));
const done = (ctx, n, back) => (close) => ({ title: w(back ? 'act.doneBack' : 'act.done', { n }), body: note('good', w('act.effect')), actions: [btn(w('act.see'), { id: 'act-see', onClick: () => { close(); ctx.go('#/runs/audit'); } }), btn(w('shell.close'), { kind: 'primary', id: 'act-close', 'data-first': true, onClick: close })] });

/** the draft: read whole, then activated */
export function reviewDraft(ctx) {
  const { map, rows } = ctx.d, from = map.set.version, print = map.draft.print, list = changesOf(map.draft.changes), unmeasured = list.filter((c) => c.unexamined), named = (l) => [...new Set(l.map((c) => c.who))].join(', '), blind = named(unmeasured), none = named(unmeasured.filter((c) => !c.lab)), inLab = unmeasured.filter((c) => c.lab), wrong = problemsOf(map);
  let sure = false, said = null, busy = false;
  const took = rows.filter((r) => r.here && r.state === 'withdrawn' && list.some((c) => c.now.endsWith(`v${r.version}`) && (c.what === r.name || c.now.includes(r.name))));
  dialog({ title: w('act.title'), wide: true, draw: (close, again) => ({
    body: [sets(from, w('act.newSet')), table(list, (c) => (wrong.some((x) => x.name === c.what) ? ['bad', w('act.kFix')] : c.unexamined ? ['wait', c.lab ? h('span', null, w('act.kLab', { x: labResult(c.lab, at) }), h('div', { class: 'sub' }, w('act.kNotHere'))) : w('act.kNone')] : ['good', w('act.kRight')])),
      h('h3', null, w('act.checks')), h('ul', { class: 'checks' },
        check(!wrong.length, w('act.cTeam'), wrong.length ? wrong.map((x) => x.why).join(' ') : w('act.cTeamOk')), check(map.team.most <= map.team.ceiling, w('act.cCalls'), w('act.cCallsOk', { n: map.team.most, max: map.team.ceiling })),
        check(map.team.unmeasured ? 'wait' : true, w('act.cRoute'), w(map.team.unmeasured ? 'act.cRouteNo' : 'act.cRouteOk')), check(blind ? 'wait' : true, w('act.cScore'), blind ? [none ? w('act.cScoreNo', { who: none }) : null, ...inLab.map((c) => w('act.cScoreLab', { who: c.who, lab: labResult(c.lab, at) }))].filter(Boolean).join('. ') : w('act.cScoreOk')),
        took.length ? check(false, w('act.cLab'), took.map((r) => `${r.name} v${r.version}: ${w('state.withdrawn').toLowerCase()}`).join(', ')) : check(null, w('act.cLab'), w('act.cLabOk'))),
      h('p', null, w('act.effect'), ' ', h('span', { class: 'muted' }, w('act.undoable', { n: from }))),
      blind ? h('label', { class: 'tick' }, h('input', { type: 'checkbox', id: 'act-sure', checked: sure, onChange: (e) => { sure = e.target.checked; again(); } }), none ? w('act.sure', { who: none }) : null, none && inLab.length ? '. ' : null, inLab.length ? w('act.sureLab', { who: named(inLab) }) : null) : null,
      said ? note('bad', h('span', null, h('strong', null, w('act.refused', { n: from })), ' ', said)) : null],
    actions: [btn(w('shell.cancel'), { id: 'act-no', onClick: close }), btn(busy ? w('shell.working') : w('act.do'), { kind: 'primary', id: 'act-yes', disabled: busy || (Boolean(blind) && !sure), onClick: async () => {
      busy = true; again();
      try { const r = await ctx.press('POST', '/api/owner/agents-draft/use', { seen: print, sure: blind ? sure : undefined }); again(done(ctx, r.set.version, false)); } catch (e) { busy = false; said = e.message; again(); }
    } })],
  }) });

}
/** an earlier set, whole */
export function reviewBack(ctx, s) {
  const from = ctx.d.map.set.version, list = s.changes.map(change); let said = null, busy = false;
  dialog({ title: w('act.titleBack', { n: s.version }), wide: true, draw: (close, again) => ({
    body: [sets(from, w('ov.setN', { n: s.version })), table(list, () => ['', w('act.kPress')]), h('h3', null, w('act.checks')), h('ul', { class: 'checks' }, check(null, w('act.cLab'), w('act.cLabOk'))), h('p', null, w('act.effect'), ' ', h('span', { class: 'muted' }, w('act.undoable', { n: from }))),
      said ? note('bad', h('span', null, h('strong', null, w('act.refused', { n: from })), ' ', said)) : null],
    actions: [btn(w('shell.cancel'), { id: 'act-no', onClick: close }), btn(busy ? w('shell.working') : w('act.doBack', { n: s.version }), { kind: 'primary', id: 'act-yes', disabled: busy, onClick: async () => {
      busy = true; again();
      try { await ctx.press('POST', `/api/owner/agents-sets/${s.version}/use`, {}); again(done(ctx, s.version, true)); } catch (e) { busy = false; said = e.message; again(); }
    } })],
  }) });
}
/** the sets there were */
export function history(ctx) {
  const { map } = ctx.d;
  dialog({ title: w('hist.title'), wide: true, draw: (close) => ({
    body: [h('p', { class: 'ink2' }, w('hist.lead', { n: map.set.version })), map.draft ? note('wait', w('hist.draftFirst')) : null,
      map.sets.length ? h('ul', { class: 'hist' }, map.sets.map((s) => h('li', null, h('div', { class: 'grow' }, h('strong', null, w('ov.setN', { n: s.version })), ' ', h('span', { class: 'small muted' }, s.at ? `${at(s.at)}, ${s.by}` : w('ov.setFirst')), h('div', { class: 'small ink2' }, s.changes.length ? s.changes.map(change).map((c) => `${c.what}: ${c.was ? `${c.was} → ` : ''}${c.now}`).join(' · ') : w('hist.same'))),
        btn(w('hist.go'), { kind: 'sm', id: `back-${s.version}`, disabled: Boolean(map.draft), onClick: () => { close(); reviewBack(ctx, s); } })))) : h('p', { class: 'muted' }, w('hist.none'))],
    actions: btn(w('shell.close'), { id: 'hist-x', onClick: close }),
  }) });
}
