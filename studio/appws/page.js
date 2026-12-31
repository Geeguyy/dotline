// The landing of Build App: what it would stand on, what it lacks, and what it shares with the workflow. It says nothing is ready that
// is not here, and offers no button that builds an app.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { soonTag } from '../ui/parts.js';
import { url } from '../router.js';
import { w } from '../words.js';
import { person, graphOf } from '../model.js';
import { ago } from '../ui/format.js';
import { data } from '../store.js';
import { inScope } from '../brain/scope.js';
import { currentOf } from '../brain/versions.js';
import { runRows } from '../runs/adapter.js';
import { modeId } from '../mode.js';
import { landing } from './workspaces.js';

export function renderApp(ctx) {
  const { d, p, route } = ctx, co = route.company, ok = (k) => inScope(d, p, [k]).filter((x) => currentOf(x)).length;
  const L = landing(d, p, { counts: { brain: ok('brain'), skills: ok('skill'), runs: runRows(d, p).length } }), steps = graphOf(d, p).nodes.length;
  // a project begun as an app has an app draft; only one begun as a workflow has “this workflow”
  const own = modeId(p) === 'app', wm = (k, v) => w(own ? `${k}.app` : k, v);
  const toFlow = () => h('a', { href: url.wf(co, p.id) }, wm('aw.at.workflow'));
  return h('div', { class: 'page narrow aw', id: 'aw-page' }, h('div', { class: 'head' }, h('h1', { tabindex: '-1' }, `${p.name}: ${w('aw.app')}`)),
    h('div', { class: 'soon aw-body' }, h('p', { class: 'ink2' }, wm('aw.lead')), p.goal ? h('p', null, p.goal) : null,
      h('section', null, h('h2', null, w('aw.stands')), L.versions.length
        ? h('ul', { class: 'plain aw-list', id: 'aw-versions' }, L.versions.map((v) => h('li', { 'data-v': v.id }, icon('release', 's16'), h('b', null, v.id), h('span', { class: 'muted' }, `${person(d, v.savedBy).name}, ${ago(v.savedAt)}${v.live ? ` · ${w('aw.live')}` : ''}`))))
        : h('p', { id: 'aw-none' }, wm(steps ? 'aw.noVersions' : 'aw.noSteps')), h('p', null, toFlow())),
      h('section', null, h('h2', null, w('aw.lacks')), h('ul', { class: 'plain aw-list', id: 'aw-lacks' }, L.lacks.filter((x) => x.state === 'later').map((x) => h('li', { 'data-lack': x.id }, icon('todo', 's16'), h('span', null, w(`aw.lack.${x.id}`)), soonTag())))),
      h('section', null, h('h2', null, w('aw.shared')), h('ul', { class: 'plain aw-list', id: 'aw-shared' }, L.shared.map((x) => h('li', null, icon({ brain: 'brain', skills: 'book', runs: 'pulse' }[x.id], 's16'), h('a', { href: url.page(co, p.id, x.id) }, w(`menu.${x.id}`)), h('span', { class: 'muted' }, w(`aw.count.${x.id}`, { n: x.count })))))),
      h('p', { class: 'actions' }, h('a', { class: 'btn', id: 'aw-back', href: url.page(co, p.id, 'overview') }, icon('workflow', 's16'), w('aw.toWorkflow')))));
}
