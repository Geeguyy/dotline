// What was found for a question: the words of the notes, quoted from the version that was read, and why each was chosen.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { inScope } from './scope.js';
import { quote } from './search.js';
import { stateMark, sourceEl } from './parts.js';

export function hitEl(ctx, hit, i, { from } = {}) {
  const { d, p, route } = ctx, q = quote(d, p, hit);
  if (!q) return h('li', { class: 'br-ans' }, stateMark('restricted'));
  const because = hit.because ? inScope(d, p).find((n) => n.id === hit.because) : null;
  return h('li', { class: 'br-ans', 'data-hit': `${hit.id}@${hit.version}` }, h('blockquote', null, q.text),
    h('p', { class: 'small' }, h('a', { href: url.item(route.company, p.id, { kind: hit.kind, id: hit.id, version: hit.version }, { line: hit.line, run: from }), id: `ans-${i}` }, `${q.name} v${q.version}`), q.sectionTitle ? h('span', { class: 'muted' }, ` · ${q.sectionTitle}`) : null, q.now !== 'approved' ? [' ', stateMark(q.now)] : null, q.newer ? h('span', { class: 'wait' }, ` ${w('br.newerIs', { v: q.newer })}`) : null),
    h('p', { class: 'small muted' }, because ? w('br.ask.because', { name: because.name }) : w('br.ask.why', { words: hit.words.join(', ') }), ' · ', w('res.f.source'), ': ', sourceEl(ctx, q.source, { short: true })));
}
export function answerEl(ctx, rec) {
  const r = rec.result;
  return h('section', { class: 'br-answer', id: 'br-answer', 'data-result': r.state },
    h('p', { class: 'small' }, h('span', { class: `st ${r.state === 'found' ? 'ok' : r.state === 'none' ? 'todo' : 'wait'}` }, icon(r.state === 'found' ? 'ok' : r.state === 'none' ? 'todo' : r.state === 'conflict' ? 'warn' : 'lock', 's16'), w(`br.ask.${r.state}`))),
    r.hits.length ? h('ol', { class: 'plain br-hits' }, r.hits.map((x, i) => hitEl(ctx, x, i, { from: rec.id }))) : h('p', { class: 'ink2' }, w(r.state === 'restricted' ? 'br.ask.restrictedWhy' : 'br.ask.noneWhy')),
    r.restricted.length && r.state !== 'restricted' ? h('p', { class: 'small muted' }, w('br.ask.someRestricted', { n: r.restricted.length })) : null);
}
