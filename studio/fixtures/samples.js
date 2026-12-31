// What a step gives in a sample run of the preview. Nothing runs: these rows were written for the preview and every number on the
// canvas after Run sample is read from them (or, for a step a person added, passed on from the step before). Shown as Sample.
// count/unit: what the step handed on · ms: how long the step would take · rows: the small table in the step
export const samples = {
  video: {
    transcript: { count: 412, unit: 'lines', ms: 180, rows: [['file', 'sofa-lamai-ep12.srt'], ['length', '12:40']] },
    source: { count: 1, unit: 'video', ms: 90, rows: [['file', 'sofa-lamai-ep12-raw.mp4'], ['length', '12:40']] },
    takes: { count: 9, unit: 'takes kept', ms: 3100, rows: [['repeated lines', '9'], ['best take kept', '9 of 9']] },
    protect: { count: 14, unit: 'spans', ms: 2400, rows: [['product names', '6'], ['prices', '5'], ['legal lines', '3']] },
    detect: { count: 37, unit: 'candidates', ms: 610, rows: [['filler words', '21'], ['false starts', '9'], ['bad takes', '7']] },
    cutlist: { count: 37, unit: 'cuts', ms: 70, rows: [['total cut', '48.2 s'], ['in order', 'yes']] },
    render: { count: 1, unit: 'video', ms: 8400, rows: [['length', '11:52'], ['cuts applied', 'from the list']] },
    qa: { count: 1, unit: 'report', ms: 1200, rows: [['black frames', '0'], ['audio jumps', '1 warning']] },
    approve: { count: 1, unit: 'approval', ms: 0, note: 'approve', rows: [['in a real run', 'waits for Napat']] },
    export: { count: 2, unit: 'files', ms: 400, rows: [['video', 'sofa-lamai-ep12-clean.mp4'], ['cut list', 'cuts-ep12.csv']] },
  },
  course: {
    card: { count: 1, unit: 'card', ms: 40, rows: [['title', 'การจัดเรียงสินค้าหน้าร้าน ระดับต้น']] },
    rules: { count: 3, unit: 'rules passed', ms: 30, rows: [['length', 'pass'], ['capitals', 'pass'], ['level', 'pass']] },
    tone: { count: 1, unit: 'review', ms: 2100, rows: [['clear at once', 'yes']] },
    report: { count: 1, unit: 'report', ms: 20 },
  },
  support: {
    msg: { count: 1, unit: 'message', ms: 30, rows: [['text', 'สั่งโซฟาไปเมื่อวันจันทร์ ของถึงเมื่อไหร่คะ']] },
    classify: { count: 1, unit: 'request', ms: 1400, rows: [['category', 'delivery'], ['confidence', '0.94']] },
    isorder: { count: 1, unit: 'request', ms: 5, path: 'order' },
    lookup: { count: 1, unit: 'order', ms: 620, rows: [['order', 'BL-20417'], ['status', 'out for delivery']] },
    draft: { count: 1, unit: 'reply', ms: 2300, rows: [['length', '212 characters'], ['promises a date', 'no']] },
    send: { count: 1, unit: 'reply', ms: 60 },
  },
  invoice: {
    pdf: { count: 1, unit: 'PDF', ms: 50, rows: [['file', 'invoice-wood-supply-0711.pdf']] },
    read: { count: 2, unit: 'pages', ms: 900, rows: [['table cells', '64']] },
    extract: { count: 11, unit: 'fields', ms: 2600, rows: [['lines', '7'], ['total', '48,150.00']] },
    totals: { count: 3, unit: 'checks passed', ms: 20, rows: [['lines = subtotal', 'pass'], ['VAT 7 %', 'pass'], ['total', 'pass']] },
    out: { count: 1, unit: 'report', ms: 30 },
  },
  alt: {
    photo: { count: 1, unit: 'photo', ms: 40, rows: [['file', 'armchair-teak-front.jpg']] },
    describe: { count: 2, unit: 'texts', ms: 2800, rows: [['Thai', '96 characters'], ['English', '88 characters']] },
    alt: { count: 2, unit: 'texts', ms: 20 },
  },
  remind: {
    appt: { count: 1, unit: 'appointment', ms: 20 },
    write: { count: 1, unit: 'SMS', ms: 1500, rows: [['length', '118 characters']] },
    check: { count: 1, unit: 'SMS', ms: 15, rows: [['condition named', 'none']] },
    sms: { count: 1, unit: 'SMS', ms: 20 },
  },
};

// the rounds of a loop in a sample: which round takes which path, and which one fails. Rounds not named take the default path.
export const rounds = {
  video: {
    'each-cut': {
      item: (r) => `cut ${r}`,
      paths: { safe: { 4: 'unsafe', 17: 'unsafe', 29: 'unsafe' } },
      values: { 4: 'overlaps “Lamai sofa” by 120 ms', 17: 'overlaps “24,900 baht” by 340 ms', 29: 'overlaps a legal line by 60 ms' },
      fail: { 23: { node: 'validate', why: 'Cut 23 ends at 12:41.3, after the video ends (12:40.0).', todo: 'wf.run.todo.cutEnd' } },
      ms: { validate: 40, safe: 2, review: 15 },
    },
  },
};
