// The repair shop's app of story R1 (many messages at once), as its maker draws it, and the 40 messages Nida pastes. Made up.
const BRANDS = [['Daikin', 'FTKM12'], ['Mitsubishi', 'MSY-JP13'], ['Panasonic', 'CS-PU12'], ['LG', 'IG13R'], ['Samsung', 'AR10TYH'], ['Carrier', 'TVEA018']], TROUBLE = ['ไม่เย็นเลย', 'น้ำหยดจากตัวเครื่อง', 'เสียงดังมากตอนกลางคืน', 'เปิดไม่ติด', 'มีกลิ่นไหม้ตอนเปิด', 'ไม่เย็นช่วงบ่าย'];
/** rows 7 and 23 name no model */
export const MESSAGES: string[] = Array.from({ length: 40 }, (_, i) => { const [brand, model] = BRANDS[i % 6], at = `บ้านหลังที่ ${i + 1}`; return [6, 22].includes(i) ? `แอร์ ${brand} ${TROUBLE[i % 6]} ${at}` : `แอร์ ${brand} รุ่น ${model} ${TROUBLE[(i * 5) % 6]} ${at}`; });
const base = { agent: null, skills: [], tools: [], notes: [] };
export const REPAIR = {
  'draft/flow.json': { steps: [
    { ...base, id: 's1', name: 'ขอรุ่นเครื่อง', who: 'code', kind: 'ask', does: '', asks: [{ when: [], has: 'model', ask: 'เครื่องรุ่นอะไรคะ' }] },
    { ...base, id: 's2', name: 'ดึงข้อมูล', who: 'code', kind: 'tool', does: '', tool: 'extract', put: 'facts', with: { text: 'message' }, set: { finds: [
      { name: 'ยี่ห้อ', take: 'words', other: 'ไม่ได้บอก', words: BRANDS.map(([value]) => ({ value, any: [] })) }, { name: 'รุ่น', take: 'model' },
      { name: 'อาการ', take: 'words', other: 'อื่น ๆ', words: [{ value: 'กลิ่นไหม้', any: ['ไหม้', 'ควัน'] }, { value: 'ไม่เย็น', any: [] }, { value: 'น้ำหยด', any: ['น้ำรั่ว'] }, { value: 'เสียงดัง', any: [] }, { value: 'เปิดไม่ติด', any: ['ไม่ติด'] }] },
      { name: 'ความเร่งด่วน', take: 'words', other: 'ปกติ', words: [{ value: 'ด่วนมาก', any: ['ไหม้', 'ควัน', 'ไฟช็อต'] }, { value: 'ด่วน', any: ['เปิดไม่ติด', 'น้ำหยด'] }] }] } },
    { ...base, id: 's3', name: 'สรุปให้ช่าง', who: 'ai', kind: 'ai', does: 'Write the facts first, one per line, as "name: value". Then one line that begins with "สรุป: " and says in one short sentence what the customer needs.' },
    { ...base, id: 's4', name: 'ครบสี่อย่าง', who: 'code', kind: 'check', does: '', check: [{ rule: 'contains', words: ['ยี่ห้อ:', 'รุ่น:', 'อาการ:', 'ความเร่งด่วน:'] }] },
    { ...base, id: 's5', name: 'คนรับเรื่องอ่าน', who: 'person', kind: 'gate', does: 'ยี่ห้อ รุ่น และอาการตรงกับข้อความไหม', to: { who: 'sender' } }] },
  'draft/form.json': { fields: [{ id: 'text', name: 'ข้อความแจ้งซ่อม', kind: 'long', must: true, max: 1000 }] },
  'draft/cases.json': { cases: [{ id: 'C-1', name: 'แอร์ไม่เย็น', given: 'แอร์ Daikin รุ่น FTKM12 ไม่เย็นเลย', expect: 'รุ่น: FTKM12', off: null }, { id: 'C-2', name: 'กลิ่นไหม้', given: 'แอร์ LG รุ่น IG13R มีกลิ่นไหม้', expect: 'ด่วนมาก', off: null }] },
} as Record<string, unknown>;
