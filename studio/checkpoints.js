// The one table of checkpoint numbers (order, 28 Dec evening). Every label, page and sentence of the preview reads it:
// code through CP, words through {cp.<area>} in words.js. No checkpoint number is typed anywhere else (tools/checkpoints test).
export const CP = {
  current: 5,
  playground: 2,
  workflow: 3,
  externalTest: 3.5, // inside Testing & evaluation, no menu entry of its own
  testing: 4, // the Node editor is held back: “later”, without a number
  brain: 5, skills: 5,
  tools: 6, toolBuilder: 6,
  runs: 5,
  releases: 7, observability: 7, settings: 7,
};
export const CP_FIRST_LATER = Math.min(...Object.values(CP).filter((n) => n > CP.current));
export const CP_LAST = Math.max(...Object.values(CP));
