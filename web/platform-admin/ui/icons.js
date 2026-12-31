// Copied from studio/ui of studio-preview bf209bf (29 Dec 2026).
// One set of line drawings, 24 by 24, one stroke, drawn here. A word always stands beside an icon (or is its tooltip when the menu is folded).
import { h } from './dom.js';

const P = {
  // menu
  projects: 'M3.5 6.5a1 1 0 0 1 1-1h5l2 2h8a1 1 0 0 1 1 1v9.5a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z',
  plus: 'M12 5v14M5 12h14',
  overview: 'M4 4.5h7v7H4zM13 4.5h7v4h-7zM13 10.5h7v9h-7zM4 13.5h7v6H4z',
  chat: 'M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3.5V16H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1zM8 9.5h8M8 12.5h5',
  brain: 'M9 4.5a3 3 0 0 0-3 3 3 3 0 0 0-1.5 5.5A3 3 0 0 0 9 18.5h.5V4.5zM15 4.5a3 3 0 0 1 3 3 3 3 0 0 1 1.5 5.5A3 3 0 0 1 15 18.5h-.5V4.5zM9.5 9H8M14.5 9H16M9.5 14H8M14.5 14H16',
  book: 'M5 4.5h10a3 3 0 0 1 3 3v12H8a3 3 0 0 1-3-3zM5 16.5a2 2 0 0 1 2-2h11M9 8.5h5',
  tool: 'M14.5 6a3.5 3.5 0 0 0 4.4 4.4l-8.3 8.3a2 2 0 0 1-2.8-2.8l8.3-8.3A3.5 3.5 0 0 0 14.5 6zM17 4.5l2.5 2.5',
  workflow: 'M4 4.5h6v4H4zM14 15.5h6v4h-6zM7 8.5v3.5a2 2 0 0 0 2 2h8v1.5M14 4.5h6v4h-6zM10 6.5h4',
  flask: 'M9.5 4h5M10 4v5.5L5 18a1.5 1.5 0 0 0 1.3 2h11.4a1.5 1.5 0 0 0 1.3-2l-5-8.5V4M7.5 14.5h9',
  release: 'M12 3.5c3 2 4.5 5 4.5 9l-2 3.5h-5l-2-3.5c0-4 1.5-7 4.5-9zM9.5 16l-2 4 3-1.5M14.5 16l2 4-3-1.5M12 9.5v.01',
  pulse: 'M3.5 12h4l2-5 4 10 2-5h5',
  settings: 'M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM9 15a2 2 0 1 0 0 4 2 2 0 0 0 0-4z',
  reset: 'M4.5 12a7.5 7.5 0 1 0 2.2-5.3M4.5 4.5v3.7h3.7',
  fold: 'M4 4.5h16v15H4zM9.5 4.5v15M15.5 10l-2 2 2 2',
  unfold: 'M4 4.5h16v15H4zM9.5 4.5v15M13.5 10l2 2-2 2',
  menu: 'M4 7h16M4 12h16M4 17h16',
  // bar
  updown: 'M8 9.5l4-4 4 4M8 14.5l4 4 4-4',
  chevDown: 'M6 9.5l6 6 6-6',
  chevUp: 'M6 14.5l6-6 6 6',
  chevRight: 'M9.5 6l6 6-6 6',
  chevLeft: 'M14.5 6l-6 6 6 6',
  back: 'M19 12H5M11 6l-6 6 6 6',
  sun: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4',
  moon: 'M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z',
  help: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9.6 9.4a2.5 2.5 0 1 1 3.4 2.3c-.6.3-1 .8-1 1.5v.6M12 16.6v.01',
  search: 'M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12zM15 15l5 5',
  close: 'M6 6l12 12M18 6L6 18',
  more: 'M6 12h.01M12 12h.01M18 12h.01',
  building: 'M5 20.5V5a1 1 0 0 1 1-1h8a1 1 0 0 1 1 1v15.5M15 9.5h3a1 1 0 0 1 1 1v10M3.5 20.5h17M8.5 8h3M8.5 11.5h3M8.5 15h3',
  undo: 'M9 14l-4.5-4.5L9 5M4.5 9.5H14a5.5 5.5 0 0 1 0 11h-3',
  redo: 'M15 14l4.5-4.5L15 5M19.5 9.5H10a5.5 5.5 0 0 0 0 11h3',
  minus: 'M5 12h14',
  fit: 'M4 9V4.5h4.5M15.5 4.5H20V9M20 15v4.5h-4.5M8.5 19.5H4V15M9 9h6v6H9z',
  tidy: 'M4 6.5h6M14 6.5h6M4 17.5h6M14 17.5h6M7 6.5v11M17 6.5v11M10 12h4',
  // state
  ok: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 12.2l2.5 2.5 4.9-5',
  block: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM6 6l12 12',
  wait: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  todo: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z',
  fail: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM9 9l6 6M15 9l-6 6',
  warn: 'M12 4l8.5 15h-17zM12 10v4M12 16.8v.01',
  draft: 'M5 19l1-4L16 5l3 3L9 18zM14 7l3 3',
  archive: 'M4 5h16v4H4zM5.5 9v10h13V9M10 12.5h4',
  rocket: 'M12 3.5c3 2 4.5 5 4.5 9l-2 3.5h-5l-2-3.5c0-4 1.5-7 4.5-9zM9.5 16l-2 4 3-1.5M14.5 16l2 4-3-1.5',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  next: 'M5 12h12M12 6l6 6-6 6',
  // graph node types
  input: 'M4 12h10M10 7l5 5-5 5M17 5h2a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-2',
  file: 'M6 3.5h8l4 4v13H6zM14 3.5V8h4M9 13h6M9 16.5h4',
  agent: 'M7 7h10v10H7zM10 10h4v4h-4zM9.5 4v3M14.5 4v3M9.5 17v3M14.5 17v3M4 9.5h3M4 14.5h3M17 9.5h3M17 14.5h3',
  code: 'M8.5 7.5L4 12l4.5 4.5M15.5 7.5L20 12l-4.5 4.5M13.5 5l-3 14',
  branch: 'M6 4.5v15M6 10c0 3 2 4.5 6 4.5h6M15 11.5l3 3-3 3M18 4.5l-3 3',
  loop: 'M17 4.5l3 3-3 3M20 7.5H9a5 5 0 0 0 0 10h1M7 19.5l-3-3 3-3M4 16.5h11a5 5 0 0 0 0-10h-1',
  person: 'M12 4a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM5 20c0-3.5 3-6 7-6s7 2.5 7 6',
  output: 'M10 12h10M16 7l5 5-5 5M7 5H5a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h2',
  // misc
  attach: 'M15.5 7.5l-6.8 6.8a2 2 0 0 0 2.8 2.8l7.1-7.1a4 4 0 0 0-5.6-5.6l-7.1 7.1a6 6 0 0 0 8.5 8.5l5.1-5.1',
  upload: 'M12 15.5v-11M7.5 9L12 4.5 16.5 9M4.5 15v3.5a1 1 0 0 0 1 1h13a1 1 0 0 0 1-1V15',
  link: 'M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1',
  bell: 'M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15zM10 20.5a2 2 0 0 0 4 0',
  lock: 'M6.5 10.5h11v9h-11zM8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5',
  doc: 'M6 3.5h8l4 4v13H6zM14 3.5V8h4',
  list: 'M9 7h11M9 12h11M9 17h11M4.5 7h.01M4.5 12h.01M4.5 17h.01',
  chart: 'M4 4.5v15h16M8 15v-3.5M12 15V8M16 15v-5.5',
  clock: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM12 7.5V12l3 2',
  eye: 'M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12zM12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z',
  later: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8 12h.01M12 12h.01M16 12h.01',
  send: 'M4.5 12L20 4.5 16 20l-4-6.5zM12 13.5l8-9',
  // agent playground
  stop: 'M7.5 7.5h9v9h-9z',
  copy: 'M9 9h10.5v10.5H9zM15 9V4.5H4.5V15H9',
  columns: 'M4 4.5h16v15H4zM12 4.5v15',
  sidebar: 'M4 4.5h16v15H4zM14.5 4.5v15',
  threads: 'M4.5 6.5h15M4.5 12h15M4.5 17.5h9',
  trash: 'M5 7h14M10 7V4.5h4V7M7 7l1 12.5h8L17 7M10.5 10.5v6M13.5 10.5v6',
  read: 'M4 6.5h6a2 2 0 0 1 2 2V19a1.5 1.5 0 0 0-1.5-1.5H4zM20 6.5h-6a2 2 0 0 0-2 2V19a1.5 1.5 0 0 1 1.5-1.5H20z',
  diff: 'M7 4.5v9M2.5 9h9M13 17.5h8.5M17 4.5l-4 15',
  spec: 'M8 4.5c-2 0-2 1.5-2 3.5s-1.5 3-2.5 4c1 1 2.5 2 2.5 4s0 3.5 2 3.5M16 4.5c2 0 2 1.5 2 3.5s1.5 3 2.5 4c-1 1-2.5 2-2.5 4s0 3.5-2 3.5',
  approve: 'M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17zM8.3 12.2l2.6 2.6 4.9-5.4',
  hide: 'M4 4.5h16v15H4zM14.5 4.5v15M9 10l2 2-2 2',
  show: 'M4 4.5h16v15H4zM14.5 4.5v15M11 10l-2 2 2 2',
  mark: '',
};

export function icon(name, cls = '') {
  const svg = h('svg:svg', { viewBox: '0 0 24 24', class: `i ${cls}`.trim(), 'aria-hidden': 'true', focusable: 'false' });
  svg.append(h('svg:path', { d: P[name] ?? P.todo }));
  return svg;
}

// the logo of dotline, as the owner gave it: the files of studio/ui/brand, drawn by brand.css in the colour of the text round them.
// mark: the line with its three dots · word: the name · lockup: the mark above the name
export const mark = () => h('span', { class: 'dl-mark', 'aria-hidden': 'true' });
export const word = () => h('span', { class: 'dl-word' }, 'dotline');
export const lockup = () => h('span', { class: 'dl-lockup', role: 'img', 'aria-label': 'dotline' });
