// The rules of the Skill, each with the step and the check that carries it, or "Not covered". Read from today's draft every time, so it
// says the same beside the draft in the Playground and in the report of Validate.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { graphOf, canEdit } from '../model.js';
import { coverageOf, checkText } from './contract.js';

export function coverageEl(ctx, { id = 'cov' } = {}) {
  const { d, p, route } = ctx;
  const g = graphOf(d, p), rows = coverageOf(d, p, g);
  if (!rows.length) return null;
  const to = (step, edit) => url.wf(route.company, p.id, { fold: route.wf?.fold, step, edit });
  const n = rows.filter((r) => r.check).length;
  // where a missing check would go: a step that already carries a rule, else the first Touchstone check
  const place = rows.find((r) => r.check)?.step ?? g.nodes.find((x) => x.type === 'check')?.id ?? g.nodes.find((x) => x.type === 'agent')?.id;
  return h('section', { class: 'cov', id }, h('h3', null, w('cov.h'), h('span', { class: 'count' }, w('cov.count', { n, total: rows.length }))),
    h('ul', null, rows.map((r) => h('li', { 'data-covered': r.check ? 'yes' : 'no' },
      h('span', { class: `st ${r.check ? 'ok' : r.critical ? 'block' : 'wait'}` }, icon(r.check ? 'ok' : r.critical ? 'block' : 'warn', 's16')),
      h('div', null, h('p', null, r.text),
        r.check ? h('p', { class: 'small muted' }, h('a', { href: to(r.step) }, r.stepName), ` · ${checkText(r.check)} · v${r.check.v}${r.check.critical ? ` · ${w('ct.critical')}` : ''}`)
          : h('p', { class: 'small muted' }, h('b', null, w('cov.none')), place && canEdit(d, p) ? [' · ', h('a', { href: to(place, true) }, w('cov.addCheck'))] : null))))));
}
