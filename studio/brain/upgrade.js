// What Project Brain adds to the demo data, once, when it is made or loaded: the approval every version had without saying so, tags,
// the project's attached files as items (d.files), the test questions of the demo. It writes into d and may run twice.
import { complete } from './versions.js';
import { fileFromSlot } from '../skills/files.js';

const TAGS = { 'protected-pauses': ['pauses', 'protected'], 'editing-decisions': ['cuts'], 'brand-voice': ['voice'], 'clinic-privacy': ['privacy'] };
export function completeBrain(d) {
  for (const it of Object.values(d.brain ?? {})) d.brain[it.id] = { ...complete(it), tags: it.tags ?? TAGS[it.id] ?? [] };
  for (const it of Object.values(d.skills ?? {})) d.skills[it.id] = complete(it);
  // its shown name since the pages say Workspace; the id stays, and the old title still leads to it
  const voice = d.brain?.['brand-voice'];
  if (voice?.name === 'Baan Lamai voice for replies') d.brain['brand-voice'] = { ...voice, name: 'Voice for replies', titles: [...(voice.titles ?? []), voice.name] };
  d.files ??= {};
  for (const p of Object.values(d.projects ?? {})) for (const [slot, f] of Object.entries(p.files ?? {})) {
    if (!f || f.ref) continue;
    const r = fileFromSlot(p, slot, f, Object.keys(d.files), d.fileText?.[f.name] != null);
    d.files[r.item.id] ??= r.item;
    p.files[slot] = { ...f, ref: r.ref };
  }
  d.asks ??= [];
  d.brainQuestions ??= d.projects?.video ? { video: [
    { id: 'Q-01', q: 'Which pauses must stay?', by: 'arisa', expect: { kind: 'note', ref: { kind: 'brain', id: 'protected-pauses', version: '2' } } },
    { id: 'Q-02', q: 'What is the delivery fee to Phuket?', by: 'arisa', expect: { kind: 'none' } },
    { id: 'Q-03', q: 'What may a message to a patient say?', by: 'arisa', sources: [{ id: 'clinic-privacy' }], expect: { kind: 'restricted' } },
  ] } : {};
  const q1 = d.brainQuestions.video?.find((x) => x.id === 'Q-01' && x.q === 'Which pauses must stay?' && !('answer' in x) && x.by === 'arisa' && !d.questionSeq?.video);
  if (q1) q1.answer = 'longer than 1.2 s';
  return d;
}
