// The Agent Playground's demo world: notes the context may tick, facts kept from earlier messages, the text of attached files,
// and the threads of each project. A seeded thread is written as the person's turns; the agent's answers are made by the same
// script and the same run rows as a live run (playground/script.js, playground/rows.js), then dated back. Made-up people only.
import { agentLib } from './agents.js';
import { addFact } from '../resources.js';
import { planRun } from '../playground/script.js';
import { effectiveSetup, materialize } from '../playground/rows.js';

export const projectNotes = {
  video: [
    { id: 'ep12', name: 'Episode 12 brief', text: 'Sofa Lamai, episode 12. Raw recording 6 min 40 s; the shop page wants it under 5 min.\nPrices said on camera: 24,900 baht (three-seat) and 19,900 baht (two-seat).\nThe promotion ends on 31 January; that sentence must stay whole.' },
  ],
  course: [
    { id: 'rules', name: 'Title rules v1', text: 'A course card title is 12–60 characters, has no word in capitals only, and names the same level as the card (Level 1–3).' },
  ],
  support: [
    { id: 'voice', name: 'Voice of the shop', text: 'Polite Thai, short sentences, the customer’s name once. Never promise a refund date; say the team checks and answers within one working day.' },
  ],
};

// text of attached files the agent may read (binary files have none: the agent sees only name, size and type)
export const fileText = {
  'sofa-lamai-ep12.srt': `1
00:00:00,400 --> 00:00:03,100
สวัสดีค่ะ วันนี้เรามาดู เอ่อ โซฟารุ่นลำไยกันนะคะ

2
00:00:03,000 --> 00:00:03,800
โซฟาลำไย

3
00:00:12,400 --> 00:00:13,900
ราคาสองหมื่นสี่พันเก้าร้อยบาท

4
00:00:14,200 --> 00:00:17,600
คือ… คือว่า ผ้าตัวนี้ ผ้าตัวนี้ซักได้ค่ะ

5
00:00:31,000 --> 00:00:34,500
โปรโมชั่นถึงวันที่สามสิบเอ็ดมกราคมนี้เท่านั้นนะคะ`,
};

// Each turn: { who, at, text } for a person; { agent: true, … } answers the turn before it (fixed text, or the script's answer).
const SEED = [
  { id: 'th-video-terms', project: 'video', title: 'Protected terms for episode 12', by: 'arisa', turns: [
    { who: 'arisa', at: 'd-2', text: 'Before we go on: Napat must approve every cut before export, he decided that yesterday. What do you still need from me for the span check?', fact: { id: 'f-approve', text: 'Napat Wongsiri approves every cut before export' } },
    { agent: true, reads: ['draft', 'skill'], fixed: 'Noted: Napat Wongsiri approves every cut before export. I keep that as a fact of this project, so other threads of Video Wording Cleanup can use it.\nFor the span check I need one choice from you; then I write it into the constraints of “Mark protected spans”.',
      ask: { q: 'Which protected terms should the span check use for episode 12?', options: ['The 31 terms in protected-terms.csv (not attached yet)', 'Only what the skill lists: product names, prices, promotion dates, legal lines'] } },
  ] },
  { id: 'th-course-cc04', project: 'course', title: 'Why CC-04 failed', by: 'arisa', turns: [
    { who: 'arisa', at: 'd-4', text: 'Kanya will check CC-04 again before she approves v1. Summarise what went wrong in the failed test rounds.', fact: { id: 'f-cc04', text: 'Kanya Srisuk checks CC-04 again before she approves v1' } },
    { agent: true },
  ] },
  { id: 'th-course-rules', project: 'course', title: 'Title rules', by: 'arisa', turns: [
    { who: 'arisa', at: 'd-2', text: 'Explain the draft.' },
    { agent: true },
  ] },
  { id: 'th-support-fails', project: 'support', title: 'Failed runs this week', by: 'arisa', turns: [
    { who: 'arisa', at: 'h-26', text: 'Summarise the failed runs of the last 7 days.' },
    { agent: true },
  ] },
  { id: 'th-support-voice', project: 'support', title: 'How replies are drafted', by: 'theerawat', turns: [
    { who: 'theerawat', at: 'd-3', text: 'Explain the draft.' },
    { agent: true },
  ] },
  { id: 'th-remind-1', project: 'remind', title: 'Reminder wording', by: 'arisa', turns: [
    { who: 'arisa', at: 'd-1', text: 'Explain the draft.' },
    { agent: true },
  ] },
];

// Makes threads, runs and facts into d. `when` resolves 'd-2' style times. Projects with a start thread (made by Start new) get it as their first thread.
export function seedPlayground(d, now, when) {
  d.agentLib = JSON.parse(JSON.stringify(agentLib), (k, v) => (typeof v === 'string' ? when(v, now) : v));
  d.projectNotes = projectNotes;
  d.fileText = fileText;
  d.projectSetup = {};
  d.threads = {};
  d.agentRuns = [];
  let n = 0;
  const nextId = (k) => `${k}-${(++n).toString(36)}`;
  const add = (spec) => {
    const p = d.projects[spec.project];
    const th = { id: spec.id, project: p.id, title: spec.title, createdAt: null, createdBy: spec.by, updatedAt: null, setup: null, draft: '', attach: [], items: [], deleted: false };
    d.threads[th.id] = th;
    let last = null;
    for (const turn of spec.turns) {
      if (!turn.agent) {
        const at = typeof turn.at === 'string' && turn.at.includes('T') ? turn.at : when(turn.at, now);
        const m = { id: nextId('m'), type: 'msg', who: turn.who, at, text: turn.text, attachments: turn.attachment ? [{ name: turn.attachment, kind: 'SKILL.md', size: null }] : [] };
        th.items.push(m);
        th.createdAt ??= at;
        if (turn.fact) addFact(d, p.id, { ...turn.fact, thread: th.id, msg: m.id, by: turn.who, at });
        last = m;
        continue;
      }
      const setup = effectiveSetup(d, p, th);
      const history = th.items.filter((i) => i.type === 'msg' && i.id !== last.id);
      const plan = planRun(d, { p, thread: th, text: last.text, setup, history, fixed: turn.fixed ?? null, reads: turn.reads, ask: turn.ask });
      const at = new Date(Date.parse(last.at) + 4_000).toISOString();
      const runId = `run_${nextId('a')}`;
      const { run, items } = materialize(d, { th, p, setup, plan, runId, msgId: nextId('m'), at, nextId });
      d.agentRuns.push(run);
      th.items.push(...items);
    }
    th.updatedAt = th.items.at(-1)?.at ?? th.createdAt;
  };
  // start threads first: they are the oldest of their project
  for (const p of Object.values(d.projects)) {
    if (!p.thread?.messages?.length) continue;
    const [first, answer] = p.thread.messages;
    const id = `th-${p.id}-start`;
    p.thread.id = id;
    add({ id, project: p.id, title: 'Start of the project', by: first.who, turns: [
      { who: first.who, at: first.at, text: first.text, attachment: first.attachment },
      ...(answer ? [{ agent: true, fixed: answer.text }] : []),
    ] });
  }
  for (const spec of SEED) add(spec);
}
