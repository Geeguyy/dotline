// Made-up workspaces and people. The signed-in person and the workspaces have neutral names; the ids stay as they were. Nothing here belongs to a real customer.
export const ME = 'arisa';

export const companies = [
  { id: 'baan', name: 'Demo Workspace', note: 'Video, shop and support workflows' },
  { id: 'rimnam', name: 'Demo Workspace B', note: 'Reminders and result summaries' },
];

export const people = {
  arisa: { id: 'arisa', name: 'Demo User', initials: 'DU', title: 'Workflow engineer', companies: ['baan', 'rimnam'] },
  napat: { id: 'napat', name: 'Napat Wongsiri', initials: 'NW', title: 'Head of content', companies: ['baan'] },
  kanya: { id: 'kanya', name: 'Kanya Srisuk', initials: 'KS', title: 'QA lead, second reviewer', companies: ['baan'] },
  theerawat: { id: 'theerawat', name: 'Theerawat Boonmee', initials: 'TB', title: 'Support lead', companies: ['baan'] },
  pimchanok: { id: 'pimchanok', name: 'Pimchanok Rattana', initials: 'PR', title: 'Finance operations', companies: ['baan'] },
  somchai: { id: 'somchai', name: 'Dr. Somchai Inta', initials: 'SI', title: 'Medical director', companies: ['rimnam'] },
  malee: { id: 'malee', name: 'Malee Chanthra', initials: 'MC', title: 'Front desk lead', companies: ['rimnam'] },
};

// The agent package every project builds with, as it comes from Agent Lab.
export const agents = {
  architect: { id: 'architect', name: 'Workflow Architect', version: '3.2', from: 'Agent Lab', approvedBy: 'kanya' },
};
