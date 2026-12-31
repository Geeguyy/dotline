// The one composer of every door: what stands beside the words (chips), the words, one Send, a small choice of what the message is (Auto unless somebody says otherwise), and the
// picker that @ and / open above them. All of it is kept with the thread. Nothing that may not be read can be sent.
import { h, fill } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { btn } from '../ui/parts.js';
import { pickList, popover } from '../ui/overlays.js';
import { size } from '../ui/format.js';
import { dispatch, data, writeSilent } from '../store.js';
import { canEdit } from '../model.js';
import { liveOfThread, openAsk, stop } from '../playground/engine.js';
import { bare } from '../brain/propose.js';
import { INTENTS, intentOf } from './actions.js';
import { triggerAt, without, rowsFor, canPick, SAYS_INTENT } from './picker.js';
import { readRef, whyNot, pinRef, sameRef } from './refs.js';
import { chip, KIND_ICON } from './chips.js';
import { openTest } from './open.js';
import { answersNote } from '../live/agentParts.js';
import { answererOf, projectChooser } from '../live/chooser.js';
import { w } from '../words.js';

const shut = {}; // composer id → the words an Escape closed the picker on, so it stays shut until they change
const later = (fn) => requestAnimationFrame(fn);
const keepable = (t) => t.items.findLast((i) => i.type === 'msg' && i.who === 'agent' && !i.superseded && i.state === 'done' && bare(i.text)) ?? null;
const CMD_ICON = { ask: 'help', propose: 'diff', brain: 'brain', skill: 'book', test: 'flask', 'save-to-brain': 'brain' };

export function composer(ctx, t, { id = 'pg-input', compact = false } = {}) {
  const { d, p } = ctx, editable = canEdit(d, p), L = liveOfThread(t.id), intent = intentOf(t), refs = t.refs ?? [];
  const who = d.live ? answererOf(d, p.id) : null;
  const ask = ['auto', 'ask'].includes(intent) && !refs.length ? openAsk(t) : null;
  const read = refs.map((r) => readRef(d, p, r)), bad = read.filter((x) => !x.ok);
  const set = (x) => dispatch('ctxCompose', { thread: t.id, ...x });
  const focus = (caret) => later(() => { const el = document.getElementById(id); el?.focus({ preventScroll: true }); if (caret != null) el?.setSelectionRange(caret, caret); });
  const fileIn = h('input', { type: 'file', hidden: true, multiple: true, id: `${id}-file`, onChange: async (e) => { for (const f of e.target.files) dispatch('pgAttach', { thread: t.id, file: await readFile(f) }); e.target.value = ''; } });

  // ---------- the picker ----------
  let rows = [], trig = null, active = 0;
  const list = h('div', { class: 'ctx-pop', id: `${id}-pick`, role: 'listbox', 'aria-label': w('ctx.pick'), hidden: true, onMousedown: (e) => e.preventDefault() });
  const picks = () => rows.filter(canPick);
  const close = () => { list.hidden = true; trig = null; ta.setAttribute('aria-expanded', 'false'); ta.removeAttribute('aria-activedescendant'); };
  const mark = () => { [...list.querySelectorAll('[role=option]:not([aria-disabled])')].forEach((el, k) => { el.classList.toggle('active', k === active); el.setAttribute('aria-selected', k === active ? 'true' : 'false'); if (k === active) { el.scrollIntoView({ block: 'nearest' }); ta.setAttribute('aria-activedescendant', el.id); } }); };
  const look = (first = true) => {
    const dd = data(), tt = dd.threads[t.id], at = ta.selectionStart ?? ta.value.length;
    trig = editable && ta.selectionStart === ta.selectionEnd ? triggerAt(ta.value, at) : null;
    if (!trig || shut[id] === ta.value) return close();
    delete shut[id];
    rows = rowsFor(dd, dd.projects[p.id], trig, { taken: tt.refs ?? [], keep: keepable(tt) });
    if (first) active = 0;
    if (active >= picks().length) active = 0;
    let n = 0;
    fill(list, rows.length ? rows.map(row) : h('p', { class: 'ctx-none small muted' }, w('ctx.none', { q: trig.q })), h('p', { class: 'ctx-keys tiny muted' }, w('ctx.keys')));
    function row(r) {
      if (r.type === 'head') return h('div', { class: 'ctx-h', role: 'presentation' }, r.text, r.more ? h('span', { class: 'muted' }, w('ctx.more', { n: r.more })) : null);
      if (r.type === 'note') return h('p', { class: 'ctx-none small muted' }, r.text);
      const can = canPick(r), k = can ? n++ : -1;
      return h('div', { class: `ctx-row ${can ? '' : 'off'}`, role: 'option', id: `${id}-o${can ? k : `x${r.name}`}`, 'aria-disabled': can ? null : 'true', 'aria-selected': 'false', 'data-pick': r.ref ? `${r.ref.kind}:${r.ref.id}@${r.ref.version ?? ''}` : r.id ?? r.task?.kind,
        onMousemove: () => { if (can && active !== k) { active = k; mark(); } }, onClick: () => can && choose(r) },
      icon(!can && r.ref ? 'lock' : r.ref ? KIND_ICON[r.ref.kind] : CMD_ICON[r.id] ?? 'draft', 's16'), h('span', { class: 'n' }, r.name), h('span', { class: 's' }, r.sub), r.on ? icon('check', 's16') : null);
    }
    list.hidden = false; ta.setAttribute('aria-expanded', 'true');
    mark();
  };
  const choose = (r) => {
    const out = without(ta.value, trig, ['brain', 'skill'].includes(r.id) ? `/${r.id} ` : '');
    if (r.type === 'ref') { set({ text: out.text, refs: [...(data().threads[t.id].refs ?? []).filter((x) => !sameRef(x, r.ref)), r.ref] }); focus(out.caret); }
    else if (r.type === 'task') { set({ text: out.text, task: r.task }); focus(out.caret); }
    else if (SAYS_INTENT.includes(r.id) && (d.live || r.id !== 'test')) { const rest = out.text.trimStart(), text = `/${r.id} ${rest}`; ta.value = text; ta.setSelectionRange(text.length, text.length); save(text); look(); } // what the message is stands in front of it
    else if (r.id === 'test') { set({ text: '' }); openTest(ctx, { refs: refs.filter((x) => x.kind === 'node'), thread: t.id, words: out.text.trim() }); }
    else if (r.id === 'save-to-brain') { const m = keepable(data().threads[t.id]); set({ text: '' }); if (m) ctx.remember(m, out.text.trim()); }
    else { ta.value = out.text; ta.setSelectionRange(out.caret, out.caret); save(out.text); look(); }
  };
  const save = (v) => writeSilent((dd) => { const tt = dd.threads[t.id]; if (tt) tt.draft = v; const pp = dd.projects[tt?.project]; if (pp?.thread?.id === t.id) pp.thread.reply = v; });

  const ph = ask ? w('pg.composerAnswer') : t.task ? w(`ctx.ph.${t.task.kind}`) : w(`ctx.ph.${intent}`);
  const ta = h('textarea', {
    class: 'composer-in', id, rows: compact ? 2 : 3, 'aria-label': w('pg.composerLabel'), placeholder: ph, value: t.draft ?? '', disabled: !editable,
    'aria-describedby': `${id}-hint`, 'aria-autocomplete': 'list', 'aria-controls': `${id}-pick`, 'aria-expanded': 'false',
    onInput: (e) => { save(e.target.value); look(); }, onClick: () => look(), onBlur: close,
    onFocus: () => later(() => { if (list.hidden && document.activeElement === ta) look(); }), // a redraw while a name is typed: the picker stays open, so Enter picks and does not send
    onKeyup: (e) => { if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) look(); },
    onKeydown: (e) => {
      if (e.isComposing) return;
      if (!list.hidden && trig) {
        const can = picks();
        if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && can.length) { e.preventDefault(); active = (active + (e.key === 'ArrowDown' ? 1 : -1) + can.length) % can.length; mark(); return; }
        if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && can[active]) { e.preventDefault(); choose(can[active]); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); shut[id] = ta.value; close(); return; }
      }
      if (e.key === 'Backspace' && refs.length && ta.selectionStart === 0 && ta.selectionEnd === 0) { e.preventDefault(); set({ refs: refs.slice(0, -1) }); focus(0); return; }
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (!L || !d.live) ctx.sendText(ta.value); }
    },
  });

  // ---------- what the message is: read from its words, or chosen for this one ----------
  const tip = (x) => w(x === 'test' && d.live ? 'tk.i.test.tip' : `ctx.i.${x}.tip`);
  const mode = h('button', { type: 'button', class: `btn sm ghost tk-mode ${intent === 'auto' ? '' : 'chosen'}`, id: `${id}-intent`, 'data-intent': intent, disabled: !editable, title: tip(intent), 'aria-label': w('tk.intent', { what: w(`ctx.i.${intent}`) }), 'aria-haspopup': 'listbox', 'aria-expanded': 'false', onClick: (e) => {
    const el = pickList({ label: w('ctx.intent'), items: INTENTS.map((x) => ({ id: x, text: w(`ctx.i.${x}`), sub: tip(x), on: x === intent })), onPick: (i) => { set({ intent: i.id, ...(i.id === 'propose' ? {} : { task: null }) }); focus(); } });
    popover(e.currentTarget, el); el.focusFirst();
  } }, w(`ctx.i.${intent}`), icon('chevDown', 's16'));

  const taskName = t.task ? (t.task.kind === 'skill-new' ? w('ctx.task.new') : w('ctx.task.change', { name: d.skills[t.task.id]?.name ?? t.task.id })) : null;
  const chips = refs.length || t.task ? h('div', { class: 'cchips in-box', role: 'group', 'aria-label': w('ctx.chips') },
    t.task ? h('span', { class: 'cchip', 'data-task': t.task.kind }, h('span', { class: 'in' }, icon('draft', 's16'), h('span', { class: 'n' }, taskName)), h('button', { type: 'button', class: 'x', id: `${id}-task-x`, 'aria-label': w('ctx.task.offWith'), title: w('ctx.task.offWith'), onClick: () => { set({ task: null }); focus(); } }, icon('close', 's16'))) : null,
    refs.map((r, i) => chip(ctx, r, { id: `${id}-x${i}`, onRemove: () => { set({ refs: refs.filter((x) => x !== r) }); focus(); } }))) : null;
  // each one that may not be read, why, and one press that mends it
  const why = bad.map((x, i) => h('p', { class: 'ctx-no small', role: 'alert' }, icon('warn', 's16'), h('span', null, whyNot(x)),
    btn(w(x.state === 'moved' ? 'ctx.useToday' : 'ctx.takeOut'), { kind: 'sm', id: `${id}-mend${i}`, onClick: () => { set({ refs: refs.flatMap((r) => (r !== x.ref ? [r] : x.state === 'moved' ? [pinRef(d, p, { kind: r.kind, id: r.id })] : [])) }); focus(); } })));

  return h('div', { class: `chatbox ${compact ? 'compact' : ''}`, 'data-intent': intent },
    ask ? h('div', { class: 'answering small' }, icon('help', 's16'), w('pg.answeringQ', { q: ask.ask.q })) : null,
    t.attach?.length ? h('ul', { class: 'pending', 'aria-label': w('pg.attached') }, t.attach.map((f, i) => h('li', { class: 'att' }, icon('doc', 's16'),
      h('span', null, f.name), h('span', { class: 'muted' }, `${size(f.size)} · ${f.kind}${f.text != null ? ` · ${w('pg.readHere')}` : ''}`),
      h('button', { type: 'button', class: 'icon-btn sm', 'aria-label': w('pg.removeFile', { name: f.name }), title: w('pg.removeFile', { name: f.name }), onClick: () => dispatch('pgUnattach', { thread: t.id, index: i }) }, icon('close', 's16'))))) : null,
    h('div', { class: 'composer-box' }, list, chips, ctx.about && !refs.length ? h('p', { class: 'tk-about small', id: `${id}-about`, title: w('tk.aboutTip') }, icon('workflow', 's16'), w('tk.about', { name: ctx.about.name })) : null, ...why, ta,
      h('div', { class: 'composer-row' },
        h('button', { type: 'button', class: 'btn sm ghost', id: `${id}-ctx`, disabled: !editable, title: w('ctx.addTip'), onClick: () => {
          const v = ta.value, gap = v && !/\s$/.test(v) ? ' ' : '';
          ta.value = `${v}${gap}@`; save(ta.value); ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); delete shut[id]; look();
        } }, icon('plus', 's16'), w('ctx.add')),
        h('button', { type: 'button', class: 'btn sm ghost icon-only', id: `${id}-attach`, disabled: !editable, 'aria-label': w('pg.attach'), onClick: () => fileIn.click(), title: w('pg.attachTip') }, icon('attach', 's16')),
        fileIn, mode,
        h('span', { class: 'sr', id: `${id}-hint` }, `${tip(intent)} ${w('pg.composerHint')}`),
        h('span', { class: 'grow' }),
        h('span', { class: 'who-send' }, d.live ? projectChooser(d, p, `${id}-who`, editable) : null, L && !d.live ? btn(L.job ? w('pg.cancelJob') : w('pg.stop'), { kind: 'sm', icon: 'stop', id: `${id}-stop`, onClick: () => stop(L.run) })
          : btn(w('pg.send'), { kind: 'sm primary', icon: 'send', id: `${id}-send`, disabled: !editable || bad.length > 0 || !!L, onClick: () => ctx.sendText(ta.value) })))),
    who && !who.ready ? h('p', { class: 'ctx-no small', role: 'status', id: `${id}-ai` }, icon('warn', 's16'), h('span', null, who.why)) : null,
    d.live ? answersNote(d) : null,
    who?.ready && (d.pretend || !d.choices) ? h('p', { class: 'ctx-say tiny muted' }, [d.choices ? null : `${who.model}.`, d.pretend ? 'A pretend program answers on this copy.' : null].filter(Boolean).join(' ')) : null);
}

// a file from the disk, read in this browser only: its text when it is text (up to 200 KB), else its name, size and kind
async function readFile(f) {
  const kind = f.type || (f.name.includes('.') ? f.name.split('.').pop().toUpperCase() : 'file');
  const texty = /^text\/|json|xml|csv|javascript|markdown|srt|vtt|yaml/.test(f.type) || /\.(md|txt|csv|srt|vtt|json|py|js|ts|yaml|yml|html|css|tsv)$/i.test(f.name);
  let text = null;
  if (texty && f.size <= 200_000) { try { text = (await f.text()).slice(0, 20_000); } catch { text = null; } }
  return { name: f.name, size: f.size, kind, text };
}
