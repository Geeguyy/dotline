// What happened in each project, newest last in the list (sorted when shown). ref says what a line speaks of: pressing it opens that.
// kind: change · file · test · approval · run · tool  (the filter of Recent activity uses these)
export const activity = [
  // Video Wording Cleanup
  { project: 'video', at: 'd-6', who: 'arisa', kind: 'change', text: 'Started the project from the skill video-wording-cleanup/SKILL.md', ref: { kind: 'thread' } },
  { project: 'video', at: 'd-6', who: 'arisa', kind: 'file', text: 'Attached the transcript sofa-lamai-ep12.srt', ref: { kind: 'step', id: 'transcript' } },
  { project: 'video', at: 'd-2', who: 'agent', kind: 'change', text: 'Workflow Architect drafted 13 steps with a loop over cut candidates', ref: { kind: 'step', id: 'validate' } },
  { project: 'video', at: 'd-1', who: 'agent', kind: 'change', text: 'Workflow Architect wrote what the client has to hand back for every step', ref: { kind: 'step', id: 'validate' } },
  { project: 'video', at: 'h-22', who: 'napat', kind: 'change', text: 'Napat set Editor approval as the last gate before export', ref: { kind: 'step', id: 'approve' } },
  { project: 'video', at: 'h-3', who: 'arisa', kind: 'test', text: 'Validation found problems in the draft', ref: { kind: 'validation' } },

  // Course Card Title QA
  { project: 'course', at: 'd-11', who: 'arisa', kind: 'change', text: 'Started the project with a prompt', ref: { kind: 'step', id: 'rules' } },
  { project: 'course', at: 'd-9', who: 'arisa', kind: 'test', text: 'Test run: 6 of 6 cases passed', ref: { kind: 'testrun', id: 'tr-c1' } },
  { project: 'course', at: 'd-6', who: 'arisa', kind: 'test', text: 'Test run: 5 of 6 passed, CC-04 failed after the length change', ref: { kind: 'testrun', id: 'tr-c2' } },
  { project: 'course', at: 'd-5', who: 'arisa', kind: 'test', text: 'Test run after the repair: 6 of 6 passed', ref: { kind: 'testrun', id: 'tr-c3' } },
  { project: 'course', at: 'd-5', who: 'arisa', kind: 'change', text: 'Saved version v1', ref: { kind: 'version', id: 'v1' } },
  { project: 'course', at: 'd-2', who: 'arisa', kind: 'approval', text: 'Asked Kanya Srisuk to approve v1', ref: { kind: 'approval' } },

  // Support Reply Triage
  { project: 'support', at: 'd-42', who: 'arisa', kind: 'test', text: 'Test run on v3: 9 of 12 passed, returns had no category', ref: { kind: 'testrun', id: 'tr-s1' } },
  { project: 'support', at: 'd-13', who: 'arisa', kind: 'change', text: 'Saved version v4 with a return category', ref: { kind: 'version', id: 'v4' } },
  { project: 'support', at: 'd-13', who: 'arisa', kind: 'test', text: 'Test run on v4: 12 of 12 passed', ref: { kind: 'testrun', id: 'tr-s2' } },
  { project: 'support', at: 'd-12', who: 'kanya', kind: 'approval', text: 'Kanya Srisuk approved v4', ref: { kind: 'approval' } },
  { project: 'support', at: 'd-12', who: 'theerawat', kind: 'change', text: 'Theerawat released v4 to Support inbox (LINE)', ref: { kind: 'version', id: 'v4' } },

  // Invoice Field Check
  { project: 'invoice', at: 'd-20', who: 'pimchanok', kind: 'file', text: 'Attached invoice-wood-supply-0711.pdf as the sample', ref: { kind: 'step', id: 'pdf' } },
  { project: 'invoice', at: 'd-19', who: 'arisa', kind: 'test', text: 'Test run on v1: 8 of 8 passed', ref: { kind: 'testrun', id: 'tr-i1' } },
  { project: 'invoice', at: 'd-3', who: 'arisa', kind: 'change', text: 'Saved version v2: VAT read from the footer table', ref: { kind: 'version', id: 'v2' } },
  { project: 'invoice', at: 'd-3', who: 'arisa', kind: 'test', text: 'Test run on v2: 7 of 8 passed, critical case INV-05 failed', ref: { kind: 'testrun', id: 'tr-i2' } },

  // Product Alt Text
  { project: 'alt', at: 'h-20', who: 'arisa', kind: 'change', text: 'Started the project with a prompt', ref: { kind: 'thread' } },
  { project: 'alt', at: 'h-20', who: 'arisa', kind: 'file', text: 'Attached armchair-teak-front.jpg', ref: { kind: 'step', id: 'photo' } },

  // Showroom Booking Reply
  { project: 'showroom', at: 'd-80', who: 'arisa', kind: 'change', text: 'Saved version v1', ref: { kind: 'version', id: 'v1' } },
  { project: 'showroom', at: 'd-40', who: 'napat', kind: 'change', text: 'Napat archived the project: the web shop has a booking page now', ref: { kind: 'settings' } },

  // Rimnam Clinic
  { project: 'remind', at: 'd-2', who: 'arisa', kind: 'test', text: 'Test run on v2: 4 of 4 passed', ref: { kind: 'testrun', id: 'tr-r1' } },
  { project: 'remind', at: 'd-1', who: 'arisa', kind: 'approval', text: 'Asked Dr. Somchai Inta to approve v2', ref: { kind: 'approval' } },
  { project: 'labsum', at: 'd-4', who: 'somchai', kind: 'change', text: 'Started the project with a prompt', ref: { kind: 'step', id: 'sum' } },
];
