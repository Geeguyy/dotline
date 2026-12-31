// One graph shape for every project, from the first day: nodes, edges, groups, versions (node types in nodeTypes.js).
// x is the lane (0 = main line, 1 = side lane), y is the row, both in grid units; the Overview and the workflow canvas read the same numbers.
// group.kind: loop (repeats its steps within limits) or phase (a named stretch of the flow, nothing more).
// node.file names a file slot of the project; node.tool names a tool in tools.js (Build App only); node.uses lists file slots it reads besides its inputs.

export const graphs = {
  'g-video': {
    id: 'g-video', project: 'video', version: 'draft',
    nodes: [
      { id: 'transcript', type: 'file', name: 'Load transcript', file: 'transcript', x: 0, y: 0, purpose: 'Reads the subtitle file of the episode with the time of every line.' },
      { id: 'source', type: 'file', name: 'Source video', file: 'source-video', x: 1, y: 0, purpose: 'The raw recording the cuts are made in.' },
      { id: 'takes', type: 'agent', name: 'Identify takes', x: 0, y: 1, uses: ['source-video'], purpose: 'Finds repeated takes of the same line and picks the best one, with the reason.' },
      { id: 'protect', type: 'agent', name: 'Mark protected spans', x: 0, y: 2, purpose: 'Marks what must never be cut: product names, prices, legal lines, as the skill lists them.' },
      { id: 'detect', type: 'agent', name: 'Detect cut candidates', x: 0, y: 3, purpose: 'Lists filler words, false starts and bad takes as cuts with start and end time.' },
      { id: 'cutlist', type: 'agent', name: 'Build cut list', x: 0, y: 4, purpose: 'Joins the candidates into one ordered cut list.' },
      { id: 'validate', type: 'capability', name: 'Validate cut candidate', x: 0, y: 5, group: 'each-cut', purpose: 'Checks one cut against every protected span.' },
      { id: 'safe', type: 'branch', name: 'Safe to cut?', x: 0, y: 6, group: 'each-cut', purpose: 'A cut that touches a protected span goes to review; the others stay in the list.', conditions: [{ label: 'unsafe', when: 'overlap_ms > 0' }, { label: 'safe', when: 'default' }] },
      { id: 'review', type: 'agent', name: 'Move to review list', x: 1, y: 6, group: 'each-cut', purpose: 'Takes the cut out of the list and asks the editor to decide.' },
      { id: 'render', type: 'capability', name: 'Render video', x: 0, y: 7, uses: ['source-video'], purpose: 'Applies the checked cut list to the source video.' },
      { id: 'qa', type: 'check', name: 'QA check', x: 0, y: 8, purpose: 'Compares the reported length, black frames and audio jumps with the cut list.' },
      { id: 'approve', type: 'human', name: 'Editor approval', who: 'napat', x: 0, y: 9, purpose: 'Napat watches the cut and approves it before export.' },
      { id: 'export', type: 'output', name: 'Export', x: 0, y: 10, purpose: 'Hands back the cut video and the cut list.' },
    ],
    edges: [
      { id: 'e1', from: 'transcript', to: 'takes' },
      { id: 'e2', from: 'source', to: 'takes' },
      { id: 'e3', from: 'takes', to: 'protect' },
      { id: 'e4', from: 'protect', to: 'detect' },
      { id: 'e5', from: 'detect', to: 'cutlist' },
      { id: 'e6', from: 'cutlist', to: 'validate' },
      { id: 'e7', from: 'validate', to: 'safe' },
      { id: 'e8', from: 'safe', to: 'review', label: 'unsafe', kind: 'branch' },
      { id: 'e9', from: 'each-cut', to: 'render', label: 'all cuts checked' },
      { id: 'e10', from: 'source', to: 'render', kind: 'data' },
      { id: 'e11', from: 'render', to: 'qa' },
      { id: 'e12', from: 'qa', to: 'approve' },
      { id: 'e13', from: 'approve', to: 'export' },
    ],
    // phases and the loop, in the order they run; the Overview folds them, the canvas may draw them as frames
    groups: [
      { id: 'prepare', kind: 'phase', label: 'Prepare', nodes: ['transcript', 'source', 'takes', 'protect', 'detect', 'cutlist'] },
      { id: 'each-cut', kind: 'loop', label: 'For each cut candidate', nodes: ['validate', 'safe', 'review'], limit: { maxItems: 400, retries: 2 }, exit: 'Every cut checked; stops after 2 failed retries of one cut.' },
      { id: 'finish', kind: 'phase', label: 'Render and review', nodes: ['render', 'qa', 'approve', 'export'] },
    ],
    versions: [{ id: 'draft', label: 'Draft', savedAt: null }],
  },

  'g-course': {
    id: 'g-course', project: 'course', version: 'v1',
    nodes: [
      { id: 'card', type: 'input', name: 'Course card', x: 0, y: 0, purpose: 'Title, subtitle and level of one course card.' },
      { id: 'rules', type: 'check', name: 'Check title rules', x: 0, y: 1, purpose: 'Length 12–60 characters, no all-capital words, level in the title matches the card.' },
      { id: 'tone', type: 'agent', name: 'Judge tone and clarity', x: 0, y: 2, purpose: 'Says if a learner understands the title at once; gives one better title when not.' },
      { id: 'report', type: 'output', name: 'QA report', x: 0, y: 3, purpose: 'Pass or fail per rule, with the suggested title.' },
    ],
    edges: [
      { id: 'e1', from: 'card', to: 'rules' }, { id: 'e2', from: 'rules', to: 'tone' }, { id: 'e3', from: 'tone', to: 'report' },
    ],
    groups: [],
    versions: [{ id: 'v1', label: 'v1', savedAt: 'd-5' }],
  },

  'g-support': {
    id: 'g-support', project: 'support', version: 'v4',
    nodes: [
      { id: 'msg', type: 'input', name: 'LINE message', x: 0, y: 0, purpose: 'A customer message from the shop’s LINE account.' },
      { id: 'classify', type: 'agent', name: 'Classify request', x: 0, y: 1, purpose: 'Order, delivery, return, product question or other.' },
      { id: 'isorder', type: 'branch', name: 'About an order?', x: 0, y: 2, purpose: 'Order and delivery questions look the order up first.', conditions: [{ label: 'order', when: "category in ['order','delivery']" }, { label: 'other', when: 'default' }] },
      { id: 'lookup', type: 'tool', name: 'Look up order', tool: 'order', x: 1, y: 2, purpose: 'Finds the order by phone number or order number.' },
      { id: 'draft', type: 'agent', name: 'Draft reply', x: 0, y: 3, purpose: 'Writes the reply in the shop’s voice, in Thai.' },
      { id: 'send', type: 'output', name: 'Send to support inbox', x: 0, y: 4, purpose: 'Puts the reply in the inbox for a person to send.' },
    ],
    edges: [
      { id: 'e1', from: 'msg', to: 'classify' }, { id: 'e2', from: 'classify', to: 'isorder' },
      { id: 'e3', from: 'isorder', to: 'lookup', label: 'order', kind: 'branch' }, { id: 'e4', from: 'isorder', to: 'draft', label: 'other' },
      { id: 'e5', from: 'lookup', to: 'draft' }, { id: 'e6', from: 'draft', to: 'send' },
    ],
    groups: [],
    versions: [{ id: 'v3', label: 'v3', savedAt: 'd-41' }, { id: 'v4', label: 'v4', savedAt: 'd-13' }],
  },

  'g-invoice': {
    id: 'g-invoice', project: 'invoice', version: 'v2',
    nodes: [
      { id: 'pdf', type: 'file', name: 'Supplier invoice', file: 'invoice-sample', x: 0, y: 0, purpose: 'One supplier invoice as PDF.' },
      { id: 'read', type: 'tool', name: 'Read PDF text', tool: 'pdf', x: 0, y: 1, purpose: 'Takes the text and table cells out of the PDF.' },
      { id: 'extract', type: 'agent', name: 'Extract fields', x: 0, y: 2, purpose: 'Supplier, tax id, date, lines, subtotal, VAT, total.' },
      { id: 'totals', type: 'code', name: 'Check totals and VAT', x: 0, y: 3, purpose: 'Lines add up to the subtotal; VAT is 7 %; total = subtotal + VAT.' },
      { id: 'out', type: 'output', name: 'Field report', x: 0, y: 4, purpose: 'The fields and every check, for finance to post.' },
    ],
    edges: [
      { id: 'e1', from: 'pdf', to: 'read' }, { id: 'e2', from: 'read', to: 'extract' }, { id: 'e3', from: 'extract', to: 'totals' }, { id: 'e4', from: 'totals', to: 'out' },
    ],
    groups: [],
    versions: [{ id: 'v1', label: 'v1', savedAt: 'd-20' }, { id: 'v2', label: 'v2', savedAt: 'd-3' }],
  },

  'g-alt': {
    id: 'g-alt', project: 'alt', version: 'draft',
    nodes: [
      { id: 'photo', type: 'file', name: 'Product photo', file: 'photo-sample', x: 0, y: 0, purpose: 'One photo from the product catalogue.' },
      { id: 'describe', type: 'agent', name: 'Describe the photo', x: 0, y: 1, purpose: 'Alt text under 125 characters, Thai and English.' },
      { id: 'alt', type: 'output', name: 'Alt text', x: 0, y: 2, purpose: 'Both texts, ready for the web shop.' },
    ],
    edges: [{ id: 'e1', from: 'photo', to: 'describe' }, { id: 'e2', from: 'describe', to: 'alt' }],
    groups: [],
    versions: [{ id: 'draft', label: 'Draft', savedAt: null }],
  },

  'g-showroom': {
    id: 'g-showroom', project: 'showroom', version: 'v1',
    nodes: [
      { id: 'req', type: 'input', name: 'Booking request', x: 0, y: 0, purpose: 'Name, branch and time asked for.' },
      { id: 'reply', type: 'agent', name: 'Write confirmation', x: 0, y: 1, purpose: 'A short confirmation in Thai.' },
      { id: 'out', type: 'output', name: 'Reply', x: 0, y: 2, purpose: 'The message to send.' },
    ],
    edges: [{ id: 'e1', from: 'req', to: 'reply' }, { id: 'e2', from: 'reply', to: 'out' }],
    groups: [],
    versions: [{ id: 'v1', label: 'v1', savedAt: 'd-80' }],
  },

  'g-remind': {
    id: 'g-remind', project: 'remind', version: 'v2',
    nodes: [
      { id: 'appt', type: 'input', name: 'Appointment', x: 0, y: 0, purpose: 'Patient first name, doctor, date and branch.' },
      { id: 'write', type: 'agent', name: 'Write reminder', x: 0, y: 1, purpose: 'A polite SMS under 140 characters.' },
      { id: 'check', type: 'check', name: 'Check no diagnosis named', x: 0, y: 2, purpose: 'Blocks any word from the list of conditions.' },
      { id: 'sms', type: 'output', name: 'SMS text', x: 0, y: 3, purpose: 'Ready for the SMS gateway.' },
    ],
    edges: [{ id: 'e1', from: 'appt', to: 'write' }, { id: 'e2', from: 'write', to: 'check' }, { id: 'e3', from: 'check', to: 'sms' }],
    groups: [],
    versions: [{ id: 'v1', label: 'v1', savedAt: 'd-30' }, { id: 'v2', label: 'v2', savedAt: 'd-2' }],
  },

  'g-labsum': {
    id: 'g-labsum', project: 'labsum', version: 'draft',
    nodes: [
      { id: 'lab', type: 'file', name: 'Lab report', file: 'lab-sample', x: 0, y: 0, purpose: 'One lab report as PDF.' },
      { id: 'sum', type: 'agent', name: 'Summarise for the doctor', x: 0, y: 1, purpose: 'Values out of range first.' },
      { id: 'note', type: 'output', name: 'Note for the doctor', x: 0, y: 2, purpose: 'Hands the summary back to the doctor who asked for it.' },
    ],
    edges: [{ id: 'e1', from: 'lab', to: 'sum' }, { id: 'e2', from: 'sum', to: 'note' }],
    groups: [],
    versions: [{ id: 'draft', label: 'Draft', savedAt: null }],
  },
};
