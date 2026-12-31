// Test sets: cases with an expected answer written by a person, and the runs of the set. Every "got" is sample output, not a machine's.
// A run lists the cases that failed; passed and total are counted from the cases, not typed.

export const tests = {
  't-course': {
    id: 't-course', project: 'course',
    cases: [
      { id: 'CC-01', name: 'Clear Thai title', input: 'พื้นฐานการจัดสต็อกสินค้า', expected: 'pass', got: 'pass' },
      { id: 'CC-02', name: 'English title, right level', input: 'Showroom Sales: Level 2', expected: 'pass', got: 'pass' },
      { id: 'CC-03', name: 'All-capital word', input: 'SAFETY first in the warehouse', expected: 'fail: all-capital word', got: 'fail: all-capital word' },
      { id: 'CC-04', name: 'Long Thai title', input: 'การดูแลลูกค้าหลังการขายสำหรับเฟอร์นิเจอร์ไม้สักและการรับประกันสินค้า', expected: 'fail: longer than 60 characters', got: 'fail: longer than 60 characters', critical: true },
      { id: 'CC-05', name: 'Level does not match card', input: 'Delivery Planning: Level 3 (card says Level 1)', expected: 'fail: level mismatch', got: 'fail: level mismatch' },
      { id: 'CC-06', name: 'Too short', input: 'สต็อก', expected: 'fail: shorter than 12 characters', got: 'fail: shorter than 12 characters' },
    ],
    runs: [
      { id: 'tr-c1', at: 'd-9', version: 'draft', failed: [], note: 'First full run.' },
      { id: 'tr-c2', at: 'd-6', version: 'draft', failed: ['CC-04'], note: 'After counting Thai characters by bytes: CC-04 passed when it should fail.', gotForFailed: { 'CC-04': 'pass' } },
      { id: 'tr-c3', at: 'd-5', version: 'v1', failed: [], note: 'Repaired: length counted in characters again. Saved as v1.' },
    ],
  },
  't-invoice': {
    id: 't-invoice', project: 'invoice',
    cases: [
      { id: 'INV-01', name: 'Supplier name', input: 'invoice-wood-supply-0711.pdf', expected: 'Wood Supply Co., Ltd.', got: 'Wood Supply Co., Ltd.' },
      { id: 'INV-02', name: 'Tax id', input: 'invoice-wood-supply-0711.pdf', expected: '0105559012345', got: '0105559012345' },
      { id: 'INV-03', name: 'Invoice date', input: 'invoice-wood-supply-0711.pdf', expected: '2026-11-07', got: '2026-11-07' },
      { id: 'INV-04', name: 'Subtotal', input: 'invoice-wood-supply-0711.pdf', expected: '10,000.00', got: '10,000.00' },
      { id: 'INV-05', name: 'Total with VAT', input: 'invoice-wood-supply-0711.pdf', expected: '10,700.00', got: '10,000.00', critical: true },
      { id: 'INV-06', name: 'VAT amount', input: 'invoice-wood-supply-0711.pdf', expected: '700.00', got: '700.00' },
      { id: 'INV-07', name: 'Line count', input: 'invoice-wood-supply-0711.pdf', expected: '4', got: '4' },
      { id: 'INV-08', name: 'Scanned invoice, tilted', input: 'invoice-scan-tilted.pdf', expected: 'Wood Supply Co., Ltd.', got: 'Wood Supply Co., Ltd.' },
    ],
    runs: [
      { id: 'tr-i1', at: 'd-19', version: 'v1', failed: [], note: 'v1, all pass.' },
      { id: 'tr-i2', at: 'd-3', version: 'v2', failed: ['INV-05'], note: 'v2 reads the total from the line above the footer, which is the subtotal.' },
    ],
  },
  't-support': {
    id: 't-support', project: 'support',
    cases: [
      ['SR-01', 'Where is my order', 'สั่งโซฟาไปเมื่อวันจันทร์ ของจะมาถึงเมื่อไหร่คะ', 'order'],
      ['SR-02', 'Delivery date change', 'ขอเลื่อนวันส่งเป็นวันเสาร์ได้ไหมครับ', 'delivery'],
      ['SR-03', 'Return a chair', 'เก้าอี้สีไม่ตรงรูป อยากคืนค่ะ', 'return'],
      ['SR-04', 'Fabric question', 'ผ้าโซฟารุ่นลำไยซักได้ไหมคะ', 'product'],
      ['SR-05', 'Refund date asked', 'คืนเงินภายในกี่วันคะ', 'return'],
      ['SR-06', 'Greeting only', 'สวัสดีค่ะ', 'other'],
      ['SR-07', 'Order number given', 'เลขที่ออเดอร์ BL-88213 ถึงไหนแล้วครับ', 'order'],
      ['SR-08', 'Showroom hours', 'โชว์รูมบางนาเปิดกี่โมงคะ', 'other'],
      ['SR-09', 'Damaged on delivery', 'โต๊ะมาถึงขาหักหนึ่งข้าง', 'return'],
      ['SR-10', 'Stock question', 'ตู้รุ่นนี้มีสีขาวไหมครับ', 'product'],
      ['SR-11', 'Assembly service', 'มีบริการประกอบไหมคะ', 'product'],
      ['SR-12', 'Angry customer', 'รอมาสองอาทิตย์แล้ว ยังไม่ได้ของเลย', 'delivery'],
    ].map(([id, name, input, cat]) => ({ id, name, input, expected: `category: ${cat}`, got: `category: ${cat}` })),
    runs: [
      { id: 'tr-s1', at: 'd-42', version: 'v3', failed: ['SR-03', 'SR-05', 'SR-09'], note: 'v3 had no return category.' },
      { id: 'tr-s2', at: 'd-13', version: 'v4', failed: [], note: 'v4 with the return category.' },
    ],
  },
  't-remind': {
    id: 't-remind', project: 'remind',
    cases: [
      { id: 'AR-01', name: 'Plain reminder', input: 'Khun Dao · Dr. Somchai · 3 Jan 10:30 · Nimman', expected: 'no condition named, under 140 chars', got: 'no condition named, 96 chars' },
      { id: 'AR-02', name: 'Diabetes clinic slot', input: 'Khun Lek · Diabetes clinic · 4 Jan 09:00', expected: 'clinic name left out', got: 'clinic name left out', critical: true },
      { id: 'AR-03', name: 'Long name', input: 'Khun Chanthawong… · 5 Jan 14:00', expected: 'under 140 chars', got: '131 chars' },
      { id: 'AR-04', name: 'Thai only', input: 'คุณสมใจ · 6 ม.ค. 11:00', expected: 'Thai reply', got: 'Thai reply' },
    ].map((c) => ({ ...c, expected: c.expected, got: c.got })),
    runs: [{ id: 'tr-r1', at: 'd-2', version: 'v2', failed: [], note: 'v2, all pass.' }],
  },
};
