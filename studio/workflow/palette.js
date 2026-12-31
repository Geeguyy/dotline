// The Add palette (p25A, p13B): floats at the left of the canvas and folds. Search; the kinds of step in groups (Input, Agent,
// Code, Tool, Condition, For each, Human approval, Output); the tools of the registry with their version and state, in Build App only (mode.js).
// Press to add (on the line that opened it, or alone beside the last one, where nothing stands);
// drag onto the canvas, onto a line or into a loop's frame.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { dispatch, ui, setUi } from '../store.js';
import { url, go } from '../router.js';
import { w } from '../words.js';
import * as G from './graph.js';
import { modeOf } from '../mode.js';
import { toolOk } from '../resources.js';

let q = '';

export function paletteEl(ctx, m, H, open, plus = null) {
  const { d, p, route } = ctx;
  const mode = modeOf(p);
  const cv = ui().cv ?? {};
  const ins = plus;
  const insEdge = ins?.edge ? m.g.edges.find((e) => e.id === ins.edge) : null;
  const insLoop = ins?.loop ? G.groupOf(m.g, ins.loop) : null;
  // closing forgets the search; a palette opened by a plus only goes away (the docked one keeps its own state)
  const setOpen = (v) => { q = ''; if (plus) setUi({ cv: { ...ui().cv, insert: null } }); else setUi({ cv: { ...ui().cv, palette: v ? 'open' : 'folded', insert: null } }); };
  if (!open) {
    // below 1700 px the palette and the inspector do not stand together: pressing Add lets the chosen step go
    return h('div', { class: 'wf-pal folded' }, h('button', { type: 'button', class: 'btn', id: 'pal-open', 'aria-expanded': 'false', 'aria-controls': 'wf-pal', onClick: () => { H.beside(route.wf?.step ?? route.wf?.frame); if (window.innerWidth < 1700 && (route.wf?.step || route.wf?.frame)) go(url.wf(route.company, p.id, { fold: route.wf.fold })); setOpen(true); queueMicrotask(() => document.getElementById('pal-q')?.focus()); } }, icon('plus', 's16'), w('wf.pal.add')));
  }
  const kindsOf = (key) => (key === 'tools'
    ? Object.values(d.tools).map((t) => ({ type: 'tool', tool: t.id, name: t.name, sub: t.stands ? t.stands : t.status === 'approved' ? `${t.version} · ${w('wf.pal.approved')}` : t.candidate?.state === 'approved' ? w('wf.pal.waitsReview') : w('wf.pal.notRegistered'), bad: !toolOk(t), uses: m.g.nodes.filter((n) => n.tool === t.id).length }))
      .sort((a, b) => b.uses - a.uses || (a.bad ? 1 : 0) - (b.bad ? 1 : 0))
    : key);
  const ext = mode.contract; // whose work a step is: said in the words of the mode
  const words = (it) => ({ text: it.name ?? (ext && it.type === 'agent' ? w('wf.pal.ext.agent') : ext && it.type === 'loop' ? w('wf.pal.ext.loop') : d.nodeTypes[it.type]?.word) ?? w('wf.loop.word'), sub: it.sub ?? w(ext && it.type === 'agent' ? 'wf.pal.doesExt.agent' : `wf.pal.does.${it.type}`) });
  const match = (it) => { const x = words(it); return !q || `${x.text} ${x.sub} ${w(`wf.pal.g.${it.type}`)}`.toLowerCase().includes(q.toLowerCase()); };
  const add = (it, el) => {
    const spec = { type: it.type, tool: it.tool };
    let out;
    if (insEdge) out = dispatch('wfInsert', { project: p.id, edge: insEdge.id, spec, at: H.placeOnLine(insEdge.id, spec) });
    else if (insLoop) out = dispatch('wfAdd', { project: p.id, spec, loop: insLoop.id, at: null });
    else out = dispatch('wfAdd', { project: p.id, spec, at: H.placeOf(spec) });
    if (out.error) { const r = el.getBoundingClientRect(); H.callout(out.error, r.right, r.top); return; }
    H.put(out.node ?? out.group);
    q = '';
    setUi({ cv: { ...ui().cv, insert: null } }, { silent: true });
    go(url.wf(route.company, p.id, { fold: route.wf.fold, ...(out.group ? { frame: out.group, edit: true } : { step: out.node }) }));
  };
  const groups = mode.palette.map(([key, list]) => {
    const items = kindsOf(list === 'tools' ? list : list.map((type) => ({ type }))).filter(match);
    if (!items.length) return null;
    return h('section', { class: 'pal-g' }, h('h3', null, ext && ['agent', 'loop'].includes(key) ? w(`wf.pal.ext.${key}`) : w(`wf.pal.g.${key}`)),
      h('ul', null, items.map((it, i) => {
        const x = words(it);
        const ic = it.type === 'loop' ? 'loop' : d.nodeTypes[it.type]?.icon ?? 'todo';
        return h('li', null, h('button', {
          type: 'button', class: `pal-item ${it.bad ? 'bad' : ''}`, id: `pal-${it.tool ?? it.type}`, 'data-type': it.type, 'data-tool': it.tool ?? null,
          'aria-label': `${x.text}. ${x.sub}`, title: `${x.text}. ${x.sub}`,
          onClick: (e) => add(it, e.currentTarget),
          onPointerdown: (e) => startPaletteDrag(e, { type: it.type, tool: it.tool }, x.text, () => add(it, e.currentTarget)),
        }, h('span', { class: 'pi' }, icon(ic, 's16')), h('span', { class: 'pt' }, h('span', { class: 'pn' }, x.text), h('span', { class: `ps ${it.bad ? 'bad' : ''}` }, x.sub))));
      })));
  }).filter(Boolean);
  const search = h('input', { class: 'input', id: 'pal-q', type: 'search', value: q, placeholder: w(mode.tools ? 'wf.pal.search' : 'wf.pal.searchSteps'), 'aria-label': w(mode.tools ? 'wf.pal.search' : 'wf.pal.searchSteps'), autocomplete: 'off',
    onInput: (e) => { q = e.target.value; window.dispatchEvent(new Event('studio:redraw')); },
    onKeydown: (e) => {
      if (e.key === 'Escape') { e.stopPropagation(); if (q) { q = ''; window.dispatchEvent(new Event('studio:redraw')); } else setOpen(false); }
      if (e.key === 'ArrowDown') { e.preventDefault(); e.currentTarget.closest('.wf-pal')?.querySelector('.pal-item')?.focus(); }
      if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.closest('.wf-pal')?.querySelector('.pal-item')?.click(); } // Enter takes the first match
    } });
  // beside the plus that asked for it, within the canvas: above the plus when the plus is low
  const sr = document.getElementById('wf-stage')?.getBoundingClientRect() ?? { width: 1200, height: 800 };
  const low = plus?.at && plus.at.y > sr.height * 0.55;
  const place = plus?.at ? { left: `${Math.max(12, Math.min(plus.at.x, sr.width - 264))}px`, ...(low ? { top: 'auto', bottom: `${Math.max(12, sr.height - plus.at.y - 24)}px` } : { top: `${Math.max(12, plus.at.y - 24)}px` }), maxHeight: `${Math.max(220, low ? plus.at.y + 12 : sr.height - plus.at.y - 12)}px` } : null;
  return h('aside', { class: `wf-pal ${plus ? 'at-plus' : ''}`, id: 'wf-pal', 'aria-label': w('wf.pal.title'), style: place ?? {},
    onKeydown: (e) => {
      if (e.key === 'Escape' && plus && !e.target.closest('input')) { e.stopPropagation(); setOpen(false); return; }
      if (!e.target.classList.contains('pal-item')) return; const all = [...e.currentTarget.querySelectorAll('.pal-item')]; const i = all.indexOf(e.target);
      if (e.key === 'ArrowDown') { e.preventDefault(); all[i + 1]?.focus(); } if (e.key === 'ArrowUp') { e.preventDefault(); (all[i - 1] ?? document.getElementById('pal-q'))?.focus(); } } },
  h('div', { class: 'pal-h' },
    h('h2', null, insEdge ? w('wf.pal.between') : insLoop ? w('wf.pal.intoLoop') : w('wf.pal.title')),
    h('button', { type: 'button', class: 'icon-btn sm', id: 'pal-fold', 'aria-label': plus ? w('wf.pal.close') : w('wf.pal.fold'), title: plus ? `${w('wf.pal.close')} (Esc)` : w('wf.pal.fold'), onClick: () => setOpen(false) }, icon(plus ? 'close' : 'sidebar', 's16'))),
  insEdge || insLoop ? h('div', { class: 'pal-ins small' },
    h('span', null, insEdge ? w('wf.pal.betweenWhat', { a: G.nameOf(m.g, insEdge.from), b: G.nameOf(m.g, insEdge.to) }) : w('wf.pal.intoWhat', { loop: insLoop.label })),
    h('button', { type: 'button', class: 'link-btn small', id: 'pal-ins-off', onClick: () => { setUi({ cv: { ...ui().cv, insert: null, palette: 'open' } }); queueMicrotask(() => document.getElementById('pal-q')?.focus()); } }, w('wf.pal.anywhere'))) : null,
  h('div', { class: 'pal-s' }, icon('search', 's16'), search),
  h('div', { class: 'pal-b' }, groups.length ? groups : h('p', { class: 'small muted' }, w('wf.pal.none', { q }))),
  h('p', { class: 'pal-foot tiny muted' }, w('wf.pal.foot'), h('br'), w('wf.pal.footRun')));
}

// a drag from the palette: a small card follows the pointer; let go over the canvas, a line or a loop's frame
export function startPaletteDrag(e, spec, label, onClick) {
  if (e.button !== 0) return;
  const start = { x: e.clientX, y: e.clientY };
  let card = null;
  let litLine = null;
  const move = (ev) => {
    if (!card && Math.hypot(ev.clientX - start.x, ev.clientY - start.y) < 6) return;
    if (!card) { card = h('div', { class: 'pal-drag' }, label); document.body.append(card); document.body.classList.add('pal-dragging'); }
    card.style.left = `${ev.clientX + 10}px`;
    card.style.top = `${ev.clientY + 8}px`;
    const hit = document.elementsFromPoint(ev.clientX, ev.clientY).find((x) => x.dataset?.hit || x.dataset?.edge);
    const id = hit?.dataset.hit ?? hit?.dataset.edge ?? null;
    if (litLine !== id) {
      document.querySelectorAll('.wl.drop-line').forEach((x) => x.classList.remove('drop-line'));
      if (id) document.querySelector(`[data-line="${CSS.escape(id)}"]`)?.classList.add('drop-line');
      litLine = id;
    }
  };
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    document.body.classList.remove('pal-dragging');
    document.querySelectorAll('.wl.drop-line').forEach((x) => x.classList.remove('drop-line'));
    if (!card) return; // a press, not a drag: the click adds it
    card.remove();
    const stage = document.getElementById('wf-stage');
    const overStage = document.elementsFromPoint(ev.clientX, ev.clientY).some((x) => x === stage) && !document.elementsFromPoint(ev.clientX, ev.clientY).some((x) => x.closest?.('.wf-pal, .wf-insp'));
    // the click that follows a drag is not a press
    const eat = (c) => { c.stopPropagation(); c.preventDefault(); window.removeEventListener('click', eat, true); };
    window.addEventListener('click', eat, true);
    setTimeout(() => window.removeEventListener('click', eat, true), 50);
    if (overStage) stage.dispatchEvent(new CustomEvent('studio:palette-drop', { detail: { spec, clientX: ev.clientX, clientY: ev.clientY } }));
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
}
