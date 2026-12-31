// Makes the demo data from the fixture files. Relative times ('d-3', 'h-5', 'm-40') become real times counted back from now.
import { companies, people, agents, ME } from './people.js';
import { projects } from './projects.js';
import { graphs } from './graphs.js';
import { nodeTypes } from './nodeTypes.js';
import { tools } from './tools.js';
import { tests } from './tests.js';
import { makeRuns } from './runs.js';
import { activity } from './activity.js';
import { sampleSkill, sampleSkillName } from './sampleSkill.js';
import { seedPlayground } from './threads.js';
import { upgradeData } from '../workflow/actions.js';
import { seedSkills, seedBrain, completeTools } from './resources.js';

export const DATA_VERSION = 5; // 2: run rows carry tokens, model and cost · 3: the video graph has phases · 4: Agent Playground (threads, agent runs) · 5: what a project builds (mode), and the contract of its steps

function when(rel, now) {
  if (typeof rel !== 'string') return rel;
  const m = /^([dhm])-(\d+(?:\.\d+)?)$/.exec(rel);
  if (!m) return rel;
  const unit = { d: 86_400_000, h: 3_600_000, m: 60_000 }[m[1]];
  return new Date(now - Number(m[2]) * unit).toISOString();
}

// every string value that looks like 'd-3' becomes a time; everything else is copied
function resolve(value, now) {
  if (Array.isArray(value)) return value.map((v) => resolve(v, now));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, resolve(v, now)]));
  return when(value, now);
}

export function seed(now = Date.now()) {
  const runs = makeRuns(now);
  const list = resolve(projects, now);
  const byId = Object.fromEntries(list.map((p) => [p.id, p]));

  // the video project was started from the sample skill: its thread holds the skill and one simulated answer
  byId.video.thread = {
    started: when('d-6', now), via: 'skill', skillName: sampleSkillName, skillRef: 'skill:video-wording-cleanup@1', // the skill's text lives in the catalogue (resources.js)
    messages: [
      { who: 'arisa', at: when('d-6', now), text: 'Make a workflow from this skill for our product videos. Start with the sofa episode 12.', attachment: sampleSkillName },
      { who: 'agent', at: when('d-6', now), simulated: true, text: 'I read the skill: 5 rules, 5 steps, 4 files it mentions. I can draft the steps now. Your client does the work, so for every step I write what it must be able to do and what it hands back. For the final video the source file of episode 12 still lacks; a test may use the shorter test files.' },
    ],
    reply: '',
    missing: [
      { name: 'sofa-lamai-ep12-raw.mp4', why: 'source video', state: 'missing', slot: 'source-video' },
      { name: 'protected-terms.csv', why: 'listed in Inputs', state: 'later' },
      { name: 'examples/sofa-ep12.srt', why: 'listed in Inputs', state: 'attached', as: 'sofa-lamai-ep12.srt' },
      { name: 'scripts/render_cuts.py', why: 'reference only, never run', state: 'later' },
    ],
  };

  const d = {
    version: DATA_VERSION,
    seededAt: new Date(now).toISOString(),
    me: ME,
    company: 'baan',
    companies, people, agents, nodeTypes,
    projects: byId,
    order: list.map((p) => p.id),
    graphs: resolve(graphs, now),
    tools: resolve(tools, now),
    tests: resolve(tests, now),
    runs,
    activity: activity.map((a, i) => ({ id: `act-${i + 1}`, ...a, at: when(a.at, now) })), // run rows join them in model.activityOf
    seq: 100,
  };
  // the one catalogue of skills, Brain and tools (RESOURCES.md), before the Playground's seed reads it
  const at = (rel) => when(rel, now);
  seedSkills(d, at); seedBrain(d, at); completeTools(d, at);
  seedPlayground(d, now, when); // threads, agent runs, notes and facts of the Agent Playground (facts go into the Brain)
  upgradeData(d); // inputs and outputs of every step, loop settings, the version each draft is compared with, sample runs
  return d;
}
