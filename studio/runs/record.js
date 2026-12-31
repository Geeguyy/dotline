// One question that was asked of the notes, as it was then: who asked, its words, what was read, what was found at which version and,
// for a knowledge test, what was expected and the verdict. The record is only read.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { person } from '../model.js';
import { dayTime } from '../ui/format.js';
import { answerEl } from '../brain/answer.js';
import { runMarks } from './marks.js';
import { expectName, foundEl, whyText } from '../testing/knowledge.js';

export function askRecord(ctx, rec) {
  const { d, p, route } = ctx, r = rec.result, t = rec.test;
  const step = (n, title, ...body) => h('li', { class: 'rec-s' }, h('span', { class: 'rec-n', 'aria-hidden': 'true' }, String(n)), h('div', null, h('h3', null, title), body));
  return h('section', { class: 'tst-one', id: 'rec', 'data-rec': rec.id }, h('div', { class: 'tst-h' },
    h('div', { class: 'tst-ht' }, h('a', { class: 'icon-btn back', href: url.page(route.company, p.id, 'runs'), 'aria-label': w('rec.back'), title: w('rec.back') }, icon('back')), h('h2', { tabindex: '-1' }, `${rec.id} ${r.q}`), runMarks(r.state, t?.verdict)),
    h('p', { class: 'small muted' }, [w(`rl.kind.${t ? 'knowledge' : 'brain'}`), person(d, rec.by).name, dayTime(rec.at)].join(' · '), rec.question ? [' · ', h('a', { href: url.page(route.company, p.id, 'testing', `knowledge/${rec.question}`) }, rec.question)] : null, rec.thread ? [' · ', h('a', { href: url.pg(route.company, p.id, rec.thread, rec.msg ? 'msg' : undefined, rec.msg ?? undefined) }, w('rl.message'))] : null)),
  h('div', { class: 'tst-scroll pad', 'data-scroll': 'rec' }, h('ol', { class: 'plain rec' },
    step(1, w('rec.words'), h('p', { class: 'small' }, r.words.join(', ') || '—')),
    step(2, w('rec.read'), h('p', { class: 'small' }, w('br.ask.over', { n: r.searched }), ' ', h('span', { class: 'muted' }, w('br.ask.how')))),
    step(3, w('rec.found'), answerEl(ctx, rec)),
    t ? step(4, w('rec.judged'), h('dl', { class: 'cs-kv', id: 'rec-judged' }, h('dt', null, w('kt.f.source')), h('dd', null, expectName(ctx, t.expect)), t.answer ? [h('dt', null, w('kt.f.answer')), h('dd', null, `“${t.answer}”`)] : null, h('dt', null, w('kt.c.found')), h('dd', null, foundEl(ctx, t.found, r.state))), h('p', null, whyText(t))) : null)));
}
