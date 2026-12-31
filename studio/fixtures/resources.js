// The catalogue's demo rows (RESOURCES.md): skills, Brain items, and what each step of the demo graphs is bound to.
// The tools stay in tools.js (the registry of today, same ids); here they get the catalogue's fields. Made-up content only.
import { sampleSkill, sampleSkillName } from './sampleSkill.js';
import { agentSkills } from './agents.js';
import { contracts } from './contracts.js';

// version 2 of the video skill: what Napat added after the first edit (the steps stay pinned to version 1 until replaced)
const SKILL_V2 = sampleSkill
  .replace('- Always keep at least 150 ms of silence around a cut.', '- Always keep at least 150 ms of silence around a cut.\n- Never cut within 300 ms before a price is spoken: the host breathes there on purpose.')
  .replace('- A take is "bad" only when a better take of the same line exists.', '- A take is "bad" only when a better take of the same line exists; when two takes are equally clean, keep the later one.');

export function seedSkills(d, when) {
  d.skills = {};
  for (const [id, s] of Object.entries(agentSkills)) {
    d.skills[id] = { id, kind: 'skill', name: s.name, scope: { level: 'platform' }, owner: 'agent-lab', status: 'approved', source: { kind: 'agent-lab', what: 'Carried by the agents of Agent Lab' }, versions: [{ v: s.version, at: when('d-40'), by: 'agent-lab', change: 'Version in use', content: s.text }] };
  }
  d.skills['video-wording-cleanup'] = {
    id: 'video-wording-cleanup', kind: 'skill', name: 'Video Wording Cleanup', scope: { level: 'project', id: 'video' }, owner: 'arisa', status: 'approved',
    source: { kind: 'file', file: sampleSkillName, by: 'arisa', at: when('d-6') },
    versions: [
      { v: '1', at: when('d-6'), by: 'arisa', change: `Imported from ${sampleSkillName}`, content: sampleSkill },
      { v: '2', at: when('d-1'), by: 'napat', change: 'Adds: no cut within 300 ms before a price; of two clean takes keep the later one', content: SKILL_V2 },
    ],
  };
}

const B = (id, name, type, scope, owner, status, source, versions) => ({ id, kind: 'brain', type, name, scope, owner, status, source, versions });
export function seedBrain(d, when) {
  d.brain = {
    'protected-pauses': B('protected-pauses', 'Protected training pauses', 'note', { level: 'project', id: 'video' }, 'napat', 'approved', { kind: 'person', by: 'napat', at: when('d-5') }, [
      { v: '1', at: when('d-5'), by: 'napat', change: 'First list', content: 'Pauses longer than 1.2 s while the host shows the sofa are kept: the viewer looks at the product there.' },
      { v: '2', at: when('d-2'), by: 'napat', change: 'Adds the pause before each price', content: 'Pauses longer than 1.2 s while the host shows the sofa are kept: the viewer looks at the product there.\nThe pause just before a price is spoken is kept too, whatever its length.' },
    ]),
    'editing-decisions': B('editing-decisions', 'Approved editing decisions', 'decision', { level: 'project', id: 'video' }, 'napat', 'approved', { kind: 'person', by: 'napat', at: when('d-3') }, [
      { v: '1', at: when('d-3'), by: 'napat', change: 'Decisions of episodes 10 and 11', content: '- A false start is cut from the first word to the restart.\n- “ครับ” and “ค่ะ” at the end of a sentence are never filler.\n- When a line is said three times, the best take is chosen by the editor, not by length.' },
    ]),
    'brand-voice': B('brand-voice', 'Voice for replies', 'knowledge', { level: 'company', id: 'baan' }, 'theerawat', 'approved', { kind: 'person', by: 'theerawat', at: when('d-50') }, [
      { v: '1', at: when('d-50'), by: 'theerawat', change: 'From the support handbook', content: 'Polite, short, in Thai. Name the order number once. Never promise a delivery hour, only a day and a window.' },
    ]),
    'clinic-privacy': B('clinic-privacy', 'Patient privacy rules', 'knowledge', { level: 'company', id: 'rimnam' }, 'malee', 'approved', { kind: 'person', by: 'malee', at: when('d-30') }, [
      { v: '1', at: when('d-30'), by: 'malee', change: 'Clinic policy', content: 'Never name a condition, a test or a medicine in a message to a patient.' },
    ]),
  };
}

// the catalogue's fields on the registry of today
export function completeTools(d, when) {
  for (const t of Object.values(d.tools ?? {})) {
    t.kind = 'tool';
    t.scope ??= { level: 'company', id: 'baan' };
    t.source ??= t.status === 'approved' ? { kind: 'registry', by: t.owner } : { kind: 'agent', by: t.proposedBy, at: t.proposedAt };
    t.versions ??= t.version ? [{ v: t.version, at: when('d-30'), by: t.owner, change: 'Registered', content: t.purpose }] : [];
  }
}

// what each step is bound to; each project only what fits its story
const r = (kind, id, version, section) => ({ kind, id, version, ...(section ? { section } : {}) });
export const bindings = {
  ...contracts,
  'g-support': {
    classify: { executor: 'runtime-ai', brain: [r('brain', 'brand-voice', '1')] },
    lookup: { tools: [r('tool', 'order', '1.4.0')] },
    draft: { executor: 'runtime-ai', brain: [r('brain', 'brand-voice', '1')], checks: ['No promised hour'] },
  },
  'g-invoice': { read: { tools: [r('tool', 'pdf', '1.3.0')] }, extract: { executor: 'runtime-ai' } },
};
