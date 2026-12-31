// The tool registry the projects bind to by id and version. Times like 'd-3' mean three days before the demo data was made.
export const tools = {
  transcript: { id: 'transcript', name: 'Transcript loader', kind: 'Built-in', status: 'approved', version: '1.0.2', owner: 'arisa', purpose: 'Reads .srt and .vtt files into lines with start and end time.' },
  render: { id: 'render', name: 'Video render (FFmpeg)', kind: 'Built-in', status: 'approved', version: '2.1.0', owner: 'arisa', purpose: 'Cuts and joins a video by a cut list; no re-encode of untouched parts.' },
  pdf: { id: 'pdf', name: 'PDF text reader', kind: 'Built-in', status: 'approved', version: '1.3.0', owner: 'arisa', purpose: 'Text and table cells out of a PDF, page by page.' },
  order: { id: 'order', name: 'Order lookup', kind: 'Connection', status: 'approved', version: '1.4.0', owner: 'theerawat', purpose: 'Finds an order in the shop system by phone or order number; read only.' },
};
