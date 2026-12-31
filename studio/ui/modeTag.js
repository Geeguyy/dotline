// What a project builds, as one quiet label at its name: Overview, Playground, Canvas and Testing show the same one.
import { h } from './dom.js';
import { icon } from './icons.js';
import { w } from '../words.js';
import { modeOf } from '../mode.js';

const iconOf = (m) => icon(m.id === 'app' ? 'columns' : 'workflow');
export const modeTag = (p) => { const m = modeOf(p); return h('span', { class: 'mode-tag', id: 'mode-tag', 'data-mode': m.id, title: w(`mode.tip.${m.id}`) }, w(`mode.${m.id}`)); };
// before a project's name wherever projects are listed: one icon in the subtle badge colours (blue: Workflow, purple: App), its word in the title and for a screen reader
export const modeBadge = (p) => { const m = modeOf(p), word = w(`mode.badge.${m.id}`); return h('span', { class: `mode-badge is-${m.id}`, 'data-mode': m.id, role: 'img', title: word, 'aria-label': word }, iconOf(m)); };
// below the project's name in the menu: what the saved project builds, in the same colours. It is read, never pressed
export const modePill = (p) => { const m = modeOf(p); return h('span', { class: `mode-pill is-${m.id}`, id: 'mode-pill', 'data-mode': m.id }, iconOf(m), w(`mode.${m.id}`)); };
