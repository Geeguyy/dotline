// What a message wants, as far as its words say it for certain. What is not certain is 'auto': the one call to the Architect answers or proposes (server/architect/change.ts). A wrong guess does no harm: Ask writes nothing, a proposal waits for Apply, and a test begins only on plain words for it. Used by the page and the server. No DOM.
const SLASH = /^\/(ask|propose|test)(?:\s+|$)/i;
const RUN = [
  /^(?:please\s+|can you\s+|could you\s+)?(?:run|start|execute)\s+(?:all\s+)?(?:the\s+|my\s+|these\s+)?(?:test(?:s| cases?| round)?|cases?)(?:\s+(?:again|now|please))*[.!]?$/i,
  /^(?:please\s+)?(?:test|validate)\s+(?:the\s+|this\s+|my\s+)?(?:workflow|draft|it)(?:\s+(?:again|now|please))*[.!]?$/i,
  /^(?:ช่วย|ขอ|กรุณา)?\s*(?:รัน|เริ่ม)\s*(?:เคสทดสอบ|เทสต์เคส|เทสเคส|เทสต์|เทส|ทดสอบ|เคส|test cases?|tests?|cases?)(?:\s*(?:นี้|ทั้งหมด|อีกครั้ง|เลย|ให้หน่อย|หน่อย|ครับ|ค่ะ|คะ))*$/i,
  /^(?:ช่วย|ขอ|กรุณา)?\s*(?:ทดสอบ|เทสต์|เทส)\s*(?:workflow|เวิร์กโฟลว์|เวิร์คโฟลว์|ร่าง|งาน)?(?:\s*(?:นี้|ทั้งหมด|อีกครั้ง|เลย|ให้หน่อย|หน่อย|ครับ|ค่ะ|คะ))*$/i,
];
/** → { intent: 'auto' | 'ask' | 'propose' | 'test', words }. chosen: what the person picked by hand, if anything */
export function readIntent(text, chosen = 'auto') {
  const t = String(text ?? '').trim(), m = SLASH.exec(t);
  if (m) return { intent: m[1].toLowerCase(), words: t.slice(m[0].length).trim() };
  if (['ask', 'propose', 'test'].includes(chosen)) return { intent: chosen, words: t };
  return { intent: RUN.some((re) => re.test(t)) ? 'test' : 'auto', words: t };
}
