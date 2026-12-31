// The workflow of a project from top to bottom: one spine, one row for each step, a branch as a short indented row with its
// condition beside the line. Groups come from the fixture's groups (loops, phases), never from names; a group folds to one row
// that keeps its number of steps and its worst state, so folding never hides a blocker. The same nodes and ids as the canvas.
// Steps are buttons: Tab moves through them, Enter opens one; hover or focus marks the steps it is joined to on the line, never with a border.
import { h } from './dom.js';
import { icon } from './icons.js';
import { w } from '../words.js';
import { flowOrder } from '../workflow/graph.js';

export const FOLD_FROM = 9; // a flow of 8 steps or fewer has no fold signs

// folded: { [groupId]: true } as the caller worked it out · onFold(groupId, folded)
export function vflow(graph, nodeTypes, { flags = {}, selected, onPick, folded = {}, onFold, calm = () => false, say = null }) { // say: the Overview's map, where every step says what it does and, at the right, whether it is filled · calm: a step whose flag is unfinished work and no fault
  const foldable = graph.nodes.length >= FOLD_FROM && graph.groups.length > 0;
  const detail = !!say || graph.nodes.length < FOLD_FROM; // a short flow has room: each step says what it does, or what it lacks
  // the order the steps run in, from the lines (a step a person put in stands where its lines put it); groups stay together
  const byIdAll = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const order = flowOrder(graph).steps.map((id) => byIdAll[id]).filter(Boolean);
  const groupOf = (id) => graph.groups.find((g) => g.nodes.includes(id));
  const nodeById = Object.fromEntries(graph.nodes.map((n) => [n.id, n]));
  const neighbours = (id) => graph.edges.filter((e) => e.kind !== 'data' && (e.from === id || e.to === id)).map((e) => (e.from === id ? e.to : e.from));

  const row = (n) => {
    const t = nodeTypes[n.type] ?? { word: n.type, icon: 'todo' };
    const flag = flags[n.id];
    const side = n.x > 0 || graph.edges.some((e) => e.to === n.id && e.kind === 'branch');
    // a side step hangs from the step of its row; the condition of the line that leads to it stands beside that line
    const into = graph.edges.find((e) => e.to === n.id && e.label && nodeById[e.from]?.type === 'branch');
    const b = h('button', {
      type: 'button', class: `vnode t-${n.type} ${flag ? (calm(n.id) ? 'owes' : 'block') : ''} ${selected === n.id ? 'sel' : ''}`, 'data-node': n.id,
      'aria-label': `${n.name}, ${t.word}${flag ? `. ${flag}` : ''}`, title: flag ? `${n.name}: ${flag}` : `${n.name} · ${t.word}`,
      'aria-pressed': selected === n.id ? 'true' : 'false',
      onClick: (e) => onPick(n, e.currentTarget),
    }, h('span', { class: 'ti' }, icon(t.icon)),
    detail ? h('span', { class: 'tx' }, h('span', { class: 'nm' }, n.name), h('span', { class: 'ds' }, (say ? null : flag) ?? n.purpose ?? '')) : h('span', { class: 'nm' }, n.name),
    say ? say(n.id) : flag ? h('span', { class: 'flag' }, icon(calm(n.id) ? 'todo' : 'warn')) : null);
    return h('li', { class: `vrow ${side ? 'side' : ''}`, 'data-row': n.id },
      side ? h('span', { class: 'elbow', 'aria-hidden': 'true' }) : null,
      side && into ? h('span', { class: 'cond' }, into.label) : null,
      b);
  };

  const list = h('ol', { class: `vflow ${detail ? 'detail' : ''} ${say ? 'map' : ''}`, 'aria-label': w('ov.graph') });
  for (let i = 0; i < order.length;) {
    const g = groupOf(order[i].id);
    if (!g) { list.append(row(order[i])); i++; continue; }
    const members = [];
    while (i < order.length && groupOf(order[i].id) === g) members.push(order[i++]);
    const shut = foldable && !!folded[g.id] && !members.some((n) => n.id === selected);
    const blocked = members.filter((n) => flags[n.id]).length;
    const state = say ? (flags[g.id] ? say(g.id) : null) : blocked ? h('span', { class: `gs ${members.every((n) => !flags[n.id] || calm(n.id)) ? '' : 'block'}` }, icon(members.every((n) => !flags[n.id] || calm(n.id)) ? 'todo' : 'warn', 's16'), w('vf.blocked', { n: blocked })) : h('span', { class: 'gs ok' }, w('vf.clear'));
    const head = h(foldable ? 'button' : 'div', {
      class: `vg-h ${g.kind}`, 'data-group': g.id,
      ...(foldable ? { type: 'button', 'aria-expanded': shut ? 'false' : 'true', 'aria-controls': `vg-${g.id}`, onClick: () => onFold?.(g.id, !shut) } : {}),
    },
    foldable ? h('span', { class: 'chev' }, icon(shut ? 'chevRight' : 'chevDown', 's16')) : null,
    g.kind === 'loop' ? h('span', { class: 'lp', title: w('vf.loop') }, icon('loop', 's16')) : null,
    h('span', { class: 'gl' }, g.label),
    h('span', { class: 'gn' }, w('vf.steps', { n: members.length })),
    state);
    list.append(h('li', { class: `vg ${g.kind} ${shut ? 'shut' : ''}`, 'data-group-row': g.id },
      head,
      shut ? null : h('ol', { class: 'vg-b', id: `vg-${g.id}` }, members.map(row))));
  }

  // hover or the Tab key: the steps it is joined to are marked on the line only (a folded group stands for its steps). The border belongs to the one row under the hand, by CSS
  const light = (id) => {
    for (const r of list.querySelectorAll('.near')) r.classList.remove('near');
    if (id) for (const nid of neighbours(id)) (list.querySelector(`[data-row="${CSS.escape(nid)}"]`) ?? (groupOf(nid) ? list.querySelector(`[data-group-row="${CSS.escape(groupOf(nid).id)}"]`) : null))?.classList.add('near');
  };
  list.addEventListener('mouseover', (e) => light(e.target.closest('.vnode')?.dataset.node));
  list.addEventListener('mouseleave', () => light(null));
  list.addEventListener('focusin', (e) => { const b = e.target.closest('.vnode'); if (b?.matches(':focus-visible')) light(b.dataset.node); });
  list.addEventListener('focusout', () => light(null));
  return list;
}
