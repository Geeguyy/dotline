// Start New, screen 1: what will you build. Two links, nothing to fill in; the mode is the address they lead to.
import { h } from '../ui/dom.js';
import { icon } from '../ui/icons.js';
import { betaTag } from '../ui/parts.js';
import { url } from '../router.js';
import { w } from '../words.js';

// drawn larger than the icons of the menu: one shape per way, in the two tones of the card it stands on
const box = (x, y) => h('svg:rect', { x, y, width: 14, height: 14, rx: 2.5 });
const DRAWN = {
  workflow: () => [h('svg:path', { d: 'M28 19v6M11 37v-4a5 5 0 0 1 5-5h24a5 5 0 0 1 5 5v4', class: 'ln' }), box(21, 5), box(4, 37), box(38, 37)],
  app: () => [h('svg:rect', { x: 4, y: 8, width: 48, height: 40, rx: 4 }), h('svg:path', { d: 'M4 18h48M10 13h.01M15 13h.01M20 13h.01M31 27h14M31 33h14M31 39h9', class: 'ln' }), h('svg:rect', { x: 11, y: 25, width: 14, height: 15, rx: 2, class: 'full' })],
};

const card = (company, mode, beta) => h('a', { class: `start-card to-${mode}`, id: `new-to-${mode}`, href: url.new(company, mode) },
  h('svg:svg', { viewBox: '0 0 56 56', class: 'start-card-pic', 'aria-hidden': 'true' }, DRAWN[mode]()),
  h('span', { class: 'start-card-t' }, h('span', { class: 'start-card-n' }, h('b', null, w(`mode.${mode}`)), beta ? betaTag() : null), h('span', { class: 'ink2' }, w(`start.${mode}.card`))));

export function renderChoose({ route }) {
  return h('div', { class: 'start start-choose' },
    h('a', { class: 'btn ghost start-out', id: 'new-out', href: url.projects(route.company) }, icon('chevLeft', 's16'), w('start.toProjects')),
    h('h1', { tabindex: '-1' }, w('start.choose.title')),
    h('p', { class: 'start-lead' }, w('start.choose.lead')),
    h('div', { class: 'start-cards' }, card(route.company, 'workflow', false), card(route.company, 'app', true)));
}
