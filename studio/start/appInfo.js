// Build App, from Start New: what can be looked at today, what is planned, and the examples of this workspace. Nothing is made here.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { betaTag, soonTag } from '../ui/parts.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { projectsOf } from '../model.js';
import { modeId } from '../mode.js';

const EXAMPLES = ['support', 'invoice'];
const PLANNED = ['interface', 'tools', 'runtime', 'monitoring'];

export function renderAppInfo({ d, route }) {
  const co = route.company, apps = projectsOf(d, co).filter((p) => modeId(p) === 'app' && !p.archived);
  const examples = apps.filter((p) => EXAMPLES.includes(p.id)), drafts = apps.filter((p) => !EXAMPLES.includes(p.id));
  const sec = (id, title, ...kids) => h('section', { class: 'panel', 'aria-labelledby': id }, h('div', { class: 'panel-h' }, h('h2', { id }, title)), ...kids);
  const links = (list) => h('ul', { class: 'plain ai-list' }, list.map((p) => h('li', null, h('a', { class: 'ai-row', 'data-id': p.id, href: url.page(co, p.id, 'app') },
    h('span', { class: 'grow' }, h('b', null, p.name), h('span', { class: 'muted small' }, p.description || p.goal)), icon('chevRight', 's16')))));
  return h('div', { class: 'start start-build start-info', id: 'app-info' },
    h('div', { class: 'start-back' }, h('a', { class: 'icon-btn', id: 'new-back', href: url.new(co), 'aria-label': w('start.back'), title: w('start.back') }, icon('chevLeft')), h('b', null, w('mode.app')), betaTag()),
    h('h1', { tabindex: '-1' }, w('mode.app')),
    h('p', { class: 'start-lead' }, w('start.app.lead')),
    h('div', { class: 'ai-grid' },
      sec('ai-now', w('start.app.nowT'), h('ul', { class: 'plain ai-list' }, [1, 2].map((n) => h('li', { class: 'ai-line' }, icon('check', 's16'), h('span', null, w(`start.app.now${n}`)))))),
      sec('ai-later', w('start.app.laterT'), h('ul', { class: 'plain ai-list' }, PLANNED.map((x) => h('li', { class: 'ai-line', 'data-soon': x }, h('span', { class: 'grow' }, h('b', null, w(`menu.${x}`)), h('span', { class: 'muted small' }, w(`start.app.l.${x}`))), soonTag()))))),
    examples.length ? sec('ai-examples', w('start.app.examples'), links(examples)) : drafts.length ? null : h('p', { class: 'muted', id: 'ai-none' }, w('start.app.none')),
    drafts.length ? sec('ai-drafts', w('start.app.drafts'), links(drafts)) : null,
    h('p', null, h('a', { class: 'btn', id: 'ai-workflow', href: url.new(co, 'workflow') }, icon('workflow', 's16'), w('start.app.workflow'))));
}
