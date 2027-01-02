// What of a Skill goes to the server and to the AI: the SKILL.md, and the files that were added to it. No DOM: tested without a browser.
import { w } from '../words.js';

/** the most a Skill may hold, as the server takes it (server/architect/skill.ts MOST): files, characters in one file, characters together */
export const MOST = { files: 20, file: 60_000, skill: 100_000 };
const long = (text) => [...text].length, n = (x) => x.toLocaleString('en');
/** the name the Skill calls a file by, without the steps out of its folder, which the server does not take */
const nameOf = (x) => x.split('/').filter((part) => part && part !== '.' && part !== '..').join('/');

/** attached means its words are here; one kept in this browser from before had only its name */
export const stateOf = (f) => (f.state === 'attached' && !f.text ? 'missing' : f.state ?? 'missing');
export const filesOf = (skill) => [{ name: 'SKILL.md', text: skill.text }, ...skill.parsed.files.filter((f) => !f.output && stateOf(f) === 'attached').map((f) => ({ name: nameOf(f.name), text: f.text }))];
const NAME = /^(?!\/)[\p{L}\p{N} ._\/-]{1,120}$/u; // what the server takes (server/architect/skill.ts NAME), once the steps out of the folder are gone
/** which file cannot go with the Skill, and why, or null. said: the names as the Skill writes them */
export function wrongName(skill) {
  const taken = new Map([['skill.md', 'SKILL.md']]);
  for (const f of skill.parsed.files.filter((x) => !x.output && stateOf(x) === 'attached')) {
    const name = nameOf(f.name); if (!NAME.test(name) || name.includes('..')) return w('start.skill.badName', { file: f.name });
    const other = taken.get(name.toLowerCase()); if (other) return w('start.skill.sameName', { file: f.name, other }); taken.set(name.toLowerCase(), f.name);
  }
  return null;
}
/** why these files are more than one Skill may hold, or null */
export function tooLong(files) {
  const big = files.find((f) => long(f.text) > MOST.file), all = files.reduce((sum, f) => sum + long(f.text), 0);
  if (big) return w('start.skill.tooLong', { file: big.name, n: n(long(big.text)), most: n(MOST.file) });
  if (files.length > MOST.files) return w('start.skill.tooMany', { n: files.length, most: MOST.files });
  return all > MOST.skill ? w('start.skill.tooLongAll', { n: n(all), most: n(MOST.skill) }) : null;
}
