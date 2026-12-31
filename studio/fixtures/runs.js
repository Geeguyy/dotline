// Sample run rows of the one deployed project (Support Reply Triage), 30 days. No machine made them: every screen that shows them says Sample.
// The rows are drawn from a fixed seed, so every reset gives the same 60 rows; all numbers on screen are counted from them.

const MESSAGES = [
  ['สั่งโซฟาไปเมื่อวันจันทร์ ของจะมาถึงเมื่อไหร่คะ', 'order'],
  ['ขอเลื่อนวันส่งเป็นวันเสาร์ได้ไหมครับ', 'delivery'],
  ['เก้าอี้สีไม่ตรงรูป อยากคืนค่ะ', 'return'],
  ['ผ้าโซฟารุ่นลำไยซักได้ไหมคะ', 'product'],
  ['เลขที่ออเดอร์ BL-88213 ถึงไหนแล้วครับ', 'order'],
  ['โชว์รูมบางนาเปิดกี่โมงคะ', 'other'],
  ['ตู้รุ่นนี้มีสีขาวไหมครับ', 'product'],
  ['มีบริการประกอบไหมคะ', 'product'],
  ['รอมาสองอาทิตย์แล้ว ยังไม่ได้ของเลย', 'delivery'],
  ['โต๊ะมาถึงขาหักหนึ่งข้าง', 'return'],
];

const FAILURES = [
  { step: 'lookup', error: 'Order lookup timed out after 8 s (shop system slow).' },
  { step: 'lookup', error: 'Order lookup: no order for this phone number.' },
  { step: 'draft', error: 'Reply longer than the 500-character limit of the inbox.' },
  { step: 'classify', error: 'Message was a sticker only; no text to classify.' },
];

// A sample price, written here so every cost on screen is worked out from it. It is not a true bill of any model.
export const PRICE = { model: 'reply-model-s (sample)', inPerMTok: 3, outPerMTok: 15, currency: 'USD' };
export const costOf = (tokensIn, tokensOut) => Math.round(((tokensIn * PRICE.inPerMTok + tokensOut * PRICE.outPerMTok) / 1e6) * 1e6) / 1e6;

function seeded(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
}

// counts per day, oldest first (day 29 ago … today); they add up to 60
const PER_DAY = [1, 2, 1, 3, 2, 1, 2, 2, 3, 1, 2, 2, 1, 3, 2, 2, 1, 2, 3, 2, 2, 1, 2, 3, 2, 3, 2, 3, 2, 2];
// which runs fail, by index in the list (oldest first): 7 of 60
const FAILED_AT = new Set([5, 13, 22, 38, 47, 52, 57]);

export function makeRuns(now, project = 'support') {
  const rnd = seeded(20261228);
  const tok = seeded(4242); // its own sequence, so adding tokens left every other field of the rows as it was
  const rows = [];
  let i = 0;
  PER_DAY.forEach((count, d) => {
    const daysAgo = PER_DAY.length - 1 - d;
    for (let k = 0; k < count; k++) {
      const hour = 8 + Math.floor(rnd() * 12);
      const minute = Math.floor(rnd() * 60);
      const day = new Date(now - daysAgo * 86_400_000);
      day.setHours(hour, minute, Math.floor(rnd() * 60), 0);
      let at = day.getTime();
      if (at > now) at = now - Math.floor(rnd() * 3_600_000) - 60_000;
      const [message, category] = MESSAGES[Math.floor(rnd() * MESSAGES.length)];
      const failed = FAILED_AT.has(i);
      const f = failed ? FAILURES[i % FAILURES.length] : null;
      // a sticker-only message stops at the first step and reads almost nothing; a long reply writes more
      const early = failed && f.step === 'classify';
      const tokensIn = early ? 180 + Math.floor(tok() * 80) : 1_100 + Math.floor(tok() * 1_300);
      const tokensOut = early ? 0 : failed && f.step === 'lookup' ? 60 + Math.floor(tok() * 60) : 160 + Math.floor(tok() * 340) + (failed ? 400 : 0);
      rows.push({
        id: `run-${(4100 + i).toString(36).toUpperCase()}`,
        project,
        startedAt: new Date(at).toISOString(),
        durationMs: failed && f.step === 'lookup' && f.error.includes('timed out') ? 8_400 + Math.floor(rnd() * 400) : 1_900 + Math.floor(rnd() * 4_200),
        status: failed ? 'failed' : 'succeeded',
        version: daysAgo > 12 ? 'v3' : 'v4',
        trigger: 'LINE message',
        input: message,
        output: failed ? null : `category: ${category} · reply drafted`,
        failedStep: f?.step ?? null,
        error: f?.error ?? null,
        model: PRICE.model, tokensIn, tokensOut, costUsd: costOf(tokensIn, tokensOut),
      });
      i++;
    }
  });
  return rows.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
}
