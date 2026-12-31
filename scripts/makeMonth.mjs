// Writes demo/month.json of three samples, one for each sample company: customer-reply, clinic-faq and repair-booking. node scripts/makeMonth.mjs
// The same seed gives the same files, so they can be read, changed and made again. The last two have only notes today: theirs is what a month would look like once such an app is used, and says so (about).
// What the first one tells: 162 jobs of five people in 30 days; รุ่น 3 came into use on day 21, and since then the step
// "AI ตรวจความหมาย" takes nearly three times as long; on two days the AI did not answer. Nobody ran any of it.
//   day: 0 … 29, 29 is today · at: the time of that day in Thailand · steps: [id, ms, tokens, usd] in the order they ran, and what broke there, if it did
import fs from 'node:fs';
import path from 'node:path';

let seed = 20261228;
const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const pick = (list) => list[Math.floor(rnd() * list.length)], around = (n, by) => Math.round(n * (1 - by + rnd() * 2 * by)), late = (n) => Math.round(n * (rnd() > 0.93 ? 1.3 + rnd() * 0.3 : 0.86 + rnd() * 0.28));

const CHANGED = 21, PER_DAY = [6, 5, 0, 3, 6, 7, 6, 5, 6, 1, 3, 7, 6, 5, 7, 6, 0, 3, 7, 6, 7, 6, 8, 2, 4, 7, 8, 6, 9, 10];
const DOWN = { 11: 4, 25: 3 }; // the day, and how many jobs the AI did not answer
const SAMPLES = path.join(import.meta.dirname, '..', 'samples'), namesOf = (company) => new Map(JSON.parse(fs.readFileSync(path.join(SAMPLES, '_company', `${company}.json`), 'utf8')).people.map((p) => [p.id, p.name]));
/** who sends, by how often: [[id, weight]] → () => [id, name], by the names of the company's own file */
const sender = (company, list) => { const names = namesOf(company), all = list.reduce((n, [, w]) => n + w, 0); return () => { let n = rnd() * all; const [id] = list.find(([, w]) => (n -= w) < 0) ?? list[0]; return [id, names.get(id)]; }; };
const who = sender('home', [['mali', 5], ['korn', 4], ['baitoey', 3], ['pui', 2], ['fahsai', 1]]);
const THINGS = ['แจกัน', 'หมอนอิง', 'โคมไฟ', 'พรมเช็ดเท้า', 'กรอบรูป', 'ผ้าม่าน', 'ชุดเชิงเทียน', 'นาฬิกาแขวน'], COLOURS = ['สีเทา', 'สีครีม', 'สีน้ำตาล', 'สีเขียว'], order = () => 100000 + Math.floor(rnd() * 90000);
const WORDS = [ // what customers write; nobody wrote these
  () => `${pick(THINGS)}ที่สั่งไปยังไม่ถึงเลย สั่งไว้ ${3 + Math.floor(rnd() * 6)} วันแล้ว เลขคำสั่งซื้อ ${order()}`, () => `ขอเปลี่ยน${pick(THINGS)}เป็น${pick(COLOURS)}ได้ไหมคะ เลขคำสั่งซื้อ ${order()}`, () => `${pick(THINGS)}แตกมา แนบรูปให้แล้ว ต้องทำอย่างไรต่อ`,
  () => `มี${pick(THINGS)}${pick(COLOURS)}ไหมคะ`, () => 'ร้านเปิดกี่โมง ไปดูของที่ร้านได้ไหม', () => `ค่าส่ง${pick(THINGS)}ไปต่างจังหวัดเท่าไร`, () => `ได้${pick(THINGS)}ผิดสี สั่ง${pick(COLOURS)}ไป เลขคำสั่งซื้อ ${order()}`,
  () => `ขอใบเสร็จของคำสั่งซื้อ ${order()}`, () => `ซื้อ${pick(THINGS)} 2 ชิ้น ส่งฟรีไหม`, () => `อยากคืน${pick(THINGS)} ยังไม่ได้แกะกล่อง เลขคำสั่งซื้อ ${order()}`, () => `${pick(THINGS)}มีขนาดใหญ่กว่านี้ไหม`,
];
const BACK = ['ลืมขอเลขคำสั่งซื้อ', 'ตอบยาวไป ขอสั้นลง', 'บอกวันส่งที่นโยบายไม่ได้ให้ไว้', 'ลืมบอกขั้นตอนต่อไป'];

/** the steps of one round of a version. broke: [the step it stopped at, why] · no: [the check that said no, why]: the round goes on, and a person reads it */
function round(version, { broke = null, no = null } = {}) {
  const v3 = version === 'v3', ai = (id, ms, into, out) => { const a = around(into, 0.12), b = around(out, 0.2); return [id, late(ms), a + b, Number((a * 3e-6 + b * 15e-6).toFixed(4))]; }, code = (id, most) => [id, 1 + Math.floor(rnd() * most)];
  const all = [v3 ? code('info', 9) : null, v3 ? ai('risk', 900, 420, 30) : null, ai('draft', v3 ? 3300 : 3100, 1180, 190), v3 ? code('cite', 14) : null, code('banned', 6), code('length', 4), ai('ai-check', v3 ? 11200 : 4000, v3 ? 1900 : 980, v3 ? 260 : 90)].filter(Boolean);
  const steps = [];
  for (const s of all) {
    if (s[0] === broke?.[0]) { steps.push({ step: s[0], ms: 120000, tokens: null, usd: null, broke: broke[1] }); break; }
    steps.push({ step: s[0], ms: s[1], ...(s.length > 2 ? { tokens: s[2], usd: s[3] } : {}), ...(s[0] === no?.[0] ? { no: no[1] } : {}) });
  }
  return steps;
}

const jobs = [];
for (const [day, many] of PER_DAY.entries()) {
  const times = Array.from({ length: many }, () => 9 * 60 + Math.floor(rnd() * 560)).sort((a, b) => a - b), version = day < CHANGED ? 'v2' : 'v3';
  times.forEach((t, i) => {
    const [whoId, name] = who(), fell = i >= 1 && i <= (DOWN[day] ?? 0), check = !fell && rnd() < 0.03, back = !fell && (check || rnd() < 0.075), why = check ? 'สัญญาผลที่นโยบายไม่ได้ให้' : pick(BACK);
    const rounds = [round(version, fell ? { broke: ['draft', 'AI ไม่ตอบใน 2 นาที'] } : check ? { no: ['ai-check', why] } : {})];
    if (back) rounds.push(round(version));
    jobs.push({ id: `M-${String(jobs.length + 1).padStart(3, '0')}`, day, at: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, whoId, who: name, version, words: pick(WORDS)(), ...(fell ? { failed: true } : {}), ...(back ? { returned: why } : {}), rounds });
  });
}
const steps = { info: 'ข้อมูลครบไหม', risk: 'คัดความเสี่ยง', draft: 'AI ร่าง', cite: 'ที่มาของแต่ละประโยค', banned: 'ไม่มีคำต้องห้าม', length: 'ความยาว', 'ai-check': 'AI ตรวจความหมาย' };
const head = { formatVersion: 1, about: 'เดือนตัวอย่าง ไม่มีใครรัน ทำด้วย scripts/makeMonth.mjs', days: PER_DAY.length, model: 'claude-sonnet-5-5', releases: [{ version: 'v3', before: 'v2', day: CHANGED, at: '08:45' }], steps };
const write = (project, first, list) => { const text = `${JSON.stringify(first, null, 2).slice(0, -2)},\n  "jobs": [\n${list.map((j) => `    ${JSON.stringify(j)}`).join(',\n')}\n  ]\n}\n`; fs.writeFileSync(path.join(SAMPLES, project, 'demo', 'month.json'), text); return Math.round(text.length / 1024); };
const kb = write('customer-reply', head, jobs);
const n = (f) => jobs.filter(f).length;
console.log(`${jobs.length} jobs · v2 ${n((j) => j.version === 'v2')} v3 ${n((j) => j.version === 'v3')} · broke ${n((j) => j.failed)} · sent back ${n((j) => j.returned)} (v3 ${n((j) => j.returned && j.version === 'v3')}) · today ${n((j) => j.day === 29)} · ${kb} KB`);

// ---------- the two companies whose app is not made yet: one version, no story, the size of the company ----------
const NOT_YET = 'เดือนตัวอย่าง ภาพของเดือนหนึ่งถ้าแอปนี้เปิดใช้แล้ว วันนี้ยังไม่มี workflow และไม่มีใครรัน ทำด้วย scripts/makeMonth.mjs';
function later({ project, company, days, people, words, back, steps: named, ms, tokens }) {
  const by = sender(company, people), list = [];
  for (const [day, many] of days.entries()) for (const t of Array.from({ length: many }, () => 9 * 60 + Math.floor(rnd() * 500)).sort((a, b) => a - b)) {
    const ai = (id, at, into, out) => { const a = around(into, 0.12), b = around(out, 0.2); return { step: id, ms: late(at), tokens: a + b, usd: Number((a * 3e-6 + b * 15e-6).toFixed(4)) }; };
    const one = () => [{ step: 'info', ms: 1 + Math.floor(rnd() * 9) }, ai('draft', ms[0], tokens[0], tokens[1]), { step: 'banned', ms: 1 + Math.floor(rnd() * 6) }, ai('ai-check', ms[1], tokens[2], 80)], [whoId, name] = by(), returned = rnd() < 0.07;
    list.push({ id: `M-${String(list.length + 1).padStart(3, '0')}`, day, at: `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`, whoId, who: name, version: 'v1', words: pick(words), ...(returned ? { returned: pick(back) } : {}), rounds: returned ? [one(), one()] : [one()] });
  }
  const size = write(project, { formatVersion: 1, about: NOT_YET, days: days.length, model: 'claude-sonnet-5-5', releases: [], steps: named }, list);
  console.log(`${project}: ${list.length} jobs · sent back ${list.filter((j) => j.returned).length} · ${size} KB`);
}
later({ project: 'clinic-faq', company: 'clinic', people: [['fonthip', 3], ['darin', 2]], ms: [2600, 3400], tokens: [760, 120, 700],
  days: [3, 4, 2, 0, 3, 4, 4, 3, 5, 2, 0, 3, 4, 3, 4, 4, 2, 0, 3, 5, 4, 3, 4, 2, 0, 4, 4, 3, 5, 3], steps: { info: 'ข้อมูลครบไหม', draft: 'AI ร่าง', banned: 'ไม่มีชื่อยาและคำวินิจฉัย', 'ai-check': 'AI ตรวจความหมาย' },
  words: ['ขอเลื่อนนัดพรุ่งนี้เป็นสัปดาห์หน้า', 'ขูดหินปูนใช้เวลากี่นาที', 'วันอาทิตย์เปิดไหม', 'นัดจัดฟันครั้งแรกต้องเตรียมอะไรบ้าง', 'สาขาไหนมีที่จอดรถ', 'ขอนัดตรวจฟันเด็ก 6 ขวบ', 'ปวดฟันมาก มีคิววันนี้ไหม', 'ใช้สิทธิประกันสังคมได้ไหม'], back: ['ลืมเสนอเวลาว่าง', 'ตอบยาวไป ขอสั้นลง', 'ไม่ได้บอกว่าสาขาไหน'] });
later({ project: 'repair-booking', company: 'repair', people: [['nida', 4], ['opas', 1]], ms: [2300, 2900], tokens: [640, 100, 560],
  days: [2, 3, 1, 0, 2, 2, 3, 2, 3, 1, 0, 2, 3, 2, 2, 3, 1, 0, 2, 3, 2, 3, 2, 2, 0, 3, 3, 2, 4, 2], steps: { info: 'ข้อมูลครบไหม', draft: 'AI ร่าง', banned: 'ไม่บอกราคานอกตาราง', 'ai-check': 'AI ตรวจความหมาย' },
  words: ['แอร์ไม่เย็น นัดวันเสาร์ได้ไหม', 'เครื่องซักผ้าไม่ปั่น ช่างเข้าวันไหนได้บ้าง', 'แอร์มีน้ำหยด ต้องเตรียมอะไรก่อนช่างมา', 'ขอเลื่อนนัดเป็นวันศุกร์', 'ตู้เย็นไม่เย็น มีค่าตรวจไหม', 'ล้างแอร์ 2 เครื่อง ใช้เวลานานไหม', 'ซ่อมไปแล้วอาการเดิมกลับมา'], back: ['ลืมถามรุ่นของเครื่อง', 'ตอบยาวไป ลูกค้าถามแค่วันนัด', 'ไม่ได้ถามว่าอยู่เขตไหน'] });
