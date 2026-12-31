// A stand-in for a renderer: one small file for each unit, and "done N" when it is whole. How it behaves is said by its arguments:
//   --out DIR --from N --to N --part NAME [--ms N each] [--break N: ends with an error at that unit] [--once FILE: breaks only the first time] [--hang N] [--file NAME: the result]
import fs from 'node:fs';
import path from 'node:path';
const arg = (name, or) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? or : process.argv[i + 1]; };
const out = arg('out'), part = arg('part', 'all'), ms = Number(arg('ms', 0));
const wait = (n) => new Promise((r) => setTimeout(r, n));
for (let n = Number(arg('from', 1)); n <= Number(arg('to', 1)); n++) {
  if (Number(arg('hang', -1)) === n) await wait(3_600_000);
  if (Number(arg('break', -1)) === n) { const once = arg('once'); if (!once || !fs.existsSync(path.join(out, once))) { if (once) fs.writeFileSync(path.join(out, once), 'x'); console.log('the graphics card went away'); process.exit(3); } }
  await wait(ms);
  // the look of a unit comes from what it is of, and a number that is new each time, as noise in a render is
  fs.writeFileSync(path.join(out, `${n}.txt`), `${part} ${n} ${process.pid} ${Math.random()}\n`);
  console.log(`done ${n}`);
}
if (arg('file')) fs.writeFileSync(path.join(out, arg('file')), fs.readdirSync(out).filter((f) => /^\d+\.txt$/.test(f)).sort().map((f) => fs.readFileSync(path.join(out, f), 'utf8')).join(''));
