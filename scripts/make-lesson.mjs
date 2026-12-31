// Makes the lesson that the sample "ตัดเสียงบทเรียน" is tried with: spoken by the voice of macOS from the lines below, with mistakes in it on purpose, so that the right answer is known.
//   node scripts/make-lesson.mjs <folder>      lesson.wav · words.txt (paste into คำพูดและเวลา) · keep.txt (ช่วงที่ห้ามตัด) · truth.json (what is to go, and what must stay)
//   --tone: a tone in the place of the voice, for the tests and for a machine without the voice
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const RATE = 24_000, VOICE = 'Kanya';
// say: the words · wait: the seconds after them · cut: it must go, and why · unsure: it sounds like a mistake and is none · keep: this wait is the learner's
const LINES = [
  { say: 'สวัสดีค่ะ วันนี้เราจะผสมสีเคลือบแจกันกัน', wait: 0.5 },
  { say: 'ใช้ดินขาวสาม เอ้ย', wait: 0.6, cut: 'พูดซ้ำ' },
  { say: 'ใช้ดินขาวสองส่วน น้ำหนึ่งส่วน', wait: 0.5 },
  { cough: 0.45, wait: 0.4, cut: 'เสียงรบกวน' },
  { say: 'คนช้า ๆ จนเนื้อเนียน', wait: 3.2, long: 'เว้นนาน' },
  { say: 'พูดตามนะคะ ดินขาวสองส่วน', wait: 0.8 },
  { say: 'อีกครั้งค่ะ ดินขาวสองส่วน', wait: 0.8, unsure: 'ไม่แน่ใจ' },
  { say: 'ลองคนเองหกวินาที เริ่มได้ค่ะ', wait: 6, keep: 'เวลาให้ฝึก' },
  { say: 'พักสีไว้สิบนาที แล้วค่อยทาแจกัน ขอบคุณค่ะ', wait: 0.4 },
];

/** a voice, or a tone of about the same length */
function spoken(text, tone, dir) {
  if (tone) { const n = Math.round(RATE * Math.max(0.6, [...text].length * 0.055)); return Int16Array.from({ length: n }, (_, i) => Math.round(9000 * Math.sin((2 * Math.PI * (180 + ([...text].length % 7) * 20) * i) / RATE) * Math.sin((Math.PI * i) / n))); }
  const file = path.join(dir, '.line.wav');
  execFileSync('/usr/bin/say', ['-v', VOICE, '-o', file, `--data-format=LEI16@${RATE}`, text]);
  const bytes = fs.readFileSync(file); fs.rmSync(file);
  let at = 12; while (bytes.toString('latin1', at, at + 4) !== 'data') at += 8 + bytes.readUInt32LE(at + 4);
  const all = new Int16Array(bytes.buffer.slice(bytes.byteOffset + at + 8, bytes.byteOffset + at + 8 + (bytes.readUInt32LE(at + 4) & ~1)));
  let from = 0, to = all.length; while (from < to && Math.abs(all[from]) < 120) from++; while (to > from && Math.abs(all[to - 1]) < 120) to--; // the silence around a line is ours to choose
  return all.slice(from, to);
}
/** a burst of noise that dies away; the same every time */
function cough(seconds) { let seed = 7; const n = Math.round(RATE * seconds); return Int16Array.from({ length: n }, (_, i) => { seed = (seed * 48271) % 2147483647; const t = i / n; return Math.round(((seed / 2147483647) * 2 - 1) * 14000 * Math.min(1, t * 25) * Math.exp(-4 * t)); }); }

export function makeLesson(dir, { tone = false } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const sound = [], words = [], keep = [], cuts = [], asked = []; let at = Math.round(RATE * 0.3);
  const put = (part) => { sound.push([at, part]); at += part.length; }, two = (n) => (n / RATE).toFixed(2), span = (a, b) => `${two(a)}–${two(b)}`;
  for (const l of LINES) {
    const from = at; put(l.say ? spoken(l.say, tone, dir) : cough(l.cough)); const to = at; at += Math.round(RATE * l.wait);
    words.push(`${span(from, to)} ${l.say ?? '(เสียงไอ)'}`);
    if (l.cut) cuts.push({ from: from / RATE, to: (l.cough ? to : at) / RATE, kind: l.cut });
    if (l.long) cuts.push({ from: to / RATE + 0.3, to: at / RATE - 0.3, kind: l.long });
    if (l.unsure) asked.push({ from: from / RATE, to: at / RATE, kind: l.unsure });
    if (l.keep) keep.push(`${span(to, at)} ${l.keep}`);
  }
  const all = new Int16Array(at); for (const [i, part] of sound) all.set(part, i);
  const head = Buffer.alloc(44), size = all.length * 2; head.write('RIFF', 0); head.writeUInt32LE(36 + size, 4); head.write('WAVEfmt ', 8); head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(1, 22); head.writeUInt32LE(RATE, 24); head.writeUInt32LE(RATE * 2, 28); head.writeUInt16LE(2, 32); head.writeUInt16LE(16, 34); head.write('data', 36); head.writeUInt32LE(size, 40);
  const files = { 'words.txt': words.join('\n'), 'keep.txt': keep.join('\n'), 'truth.json': JSON.stringify({ seconds: at / RATE, rate: RATE, cuts, asked }, null, 2) };
  fs.writeFileSync(path.join(dir, 'lesson.wav'), Buffer.concat([head, Buffer.from(all.buffer)])); for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), `${text}\n`);
  return { sound: path.join(dir, 'lesson.wav'), words: files['words.txt'], keep: files['keep.txt'], seconds: at / RATE, rate: RATE, cuts, asked };
}
if (import.meta.main) { const dir = process.argv[2]; if (!dir || dir.startsWith('-')) throw new Error('say where: node scripts/make-lesson.mjs <folder>'); const l = makeLesson(dir, { tone: process.argv.includes('--tone') }); console.log(`${l.sound}: ${l.seconds.toFixed(1)} seconds, ${l.cuts.length} places to cut, ${l.asked.length} to ask about`); }
