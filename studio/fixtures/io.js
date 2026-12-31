// What each step of the demo graphs takes in and gives out (types in workflow/graph.js). The seed writes them on the nodes;
// demo data saved in a browser before the canvas existed gets them on load (workflow/graph.js upgradeGraph), so old data keeps working.
const i = (name, type, required = true) => ({ name, type, required });
const o = (name, type) => ({ name, type });

export const io = {
  'g-video': {
    transcript: { in: [], out: o('subtitle lines', 'lines') },
    source: { in: [], out: o('source video', 'video') },
    takes: { in: [i('subtitle lines', 'lines'), i('video', 'video')], out: o('best takes', 'takes') },
    protect: { in: [i('best takes', 'takes')], out: o('marked transcript', 'spans') },
    detect: { in: [i('marked transcript', 'spans')], out: o('cut candidates', 'cuts') },
    cutlist: { in: [i('cut candidates', 'cuts')], out: o('cut list', 'cuts') },
    validate: { in: [i('cut', 'cut')], out: o('check result', 'verdict') },
    safe: { in: [i('check result', 'verdict')], out: o('check result', 'verdict') },
    review: { in: [i('check result', 'verdict')], out: o('cut for review', 'cut') },
    render: { in: [i('checked cut list', 'cuts'), i('video', 'video')], out: o('cut video', 'video') },
    qa: { in: [i('cut video', 'video')], out: o('QA report', 'report') },
    approve: { in: [i('QA report', 'report')], out: o('approval', 'approval') },
    export: { in: [i('approval', 'approval')], out: null },
  },
  'g-course': {
    card: { in: [], out: o('course card', 'card') },
    rules: { in: [i('course card', 'card')], out: o('rule results', 'rules') },
    tone: { in: [i('rule results', 'rules')], out: o('title review', 'review') },
    report: { in: [i('title review', 'review')], out: null },
  },
  'g-support': {
    msg: { in: [], out: o('LINE message', 'message') },
    classify: { in: [i('LINE message', 'message')], out: o('sorted request', 'request') },
    isorder: { in: [i('sorted request', 'request')], out: o('sorted request', 'request') },
    lookup: { in: [i('sorted request', 'request')], out: o('request with order', 'request') },
    draft: { in: [i('request', 'request')], out: o('reply draft', 'reply') },
    send: { in: [i('reply draft', 'reply')], out: null },
  },
  'g-invoice': {
    pdf: { in: [], out: o('invoice PDF', 'pdf') },
    read: { in: [i('invoice PDF', 'pdf')], out: o('text and cells', 'text') },
    extract: { in: [i('text and cells', 'text')], out: o('invoice fields', 'fields') },
    totals: { in: [i('invoice fields', 'fields')], out: o('checked fields', 'fields') },
    out: { in: [i('checked fields', 'fields')], out: null },
  },
  'g-alt': {
    photo: { in: [], out: o('product photo', 'image') },
    describe: { in: [i('product photo', 'image')], out: o('alt text', 'alt') },
    alt: { in: [i('alt text', 'alt')], out: null },
  },
  'g-showroom': {
    req: { in: [], out: o('booking request', 'booking') },
    reply: { in: [i('booking request', 'booking')], out: o('confirmation', 'reply') },
    out: { in: [i('confirmation', 'reply')], out: null },
  },
  'g-remind': {
    appt: { in: [], out: o('appointment', 'appointment') },
    write: { in: [i('appointment', 'appointment')], out: o('reminder text', 'sms') },
    check: { in: [i('reminder text', 'sms')], out: o('checked text', 'sms') },
    sms: { in: [i('checked text', 'sms')], out: null },
  },
  'g-labsum': {
    lab: { in: [], out: o('lab report', 'lab') },
    sum: { in: [i('lab report', 'lab')], out: o('summary', 'summary') },
    note: { in: [i('summary', 'summary')], out: null },
  },
};

// the settings of the fixture's loops that the graph file leaves out
export const loops = {
  'g-video': { 'each-cut': { over: 'cutlist', onFail: 'stop', stop: null, collect: 'checked cut list' } },
};

// what a tool takes in and gives out; a step that uses the tool takes the same
export const toolIo = {
  transcript: { in: [i('subtitle file', 'file')], out: o('subtitle lines', 'lines') },
  render: { in: [i('cut list', 'cuts'), i('video', 'video')], out: o('cut video', 'video') },
  pdf: { in: [i('PDF', 'pdf')], out: o('text and cells', 'text') },
  order: { in: [i('request', 'request')], out: o('request with order', 'request') },
};
