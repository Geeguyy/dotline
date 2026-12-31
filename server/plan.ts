// The engineer's map of a project: the plan from map.json, with what really happened in each step.
// Every line a box shows comes from SQL (jobs, runs, steps, approvals) or the project's files (versions, tests);
// when there is nothing yet, the box says so instead of making something up.
import { type AiStep } from './versions.ts';

// what a box shows besides text: one picture, several as a grid, or a video, from the project's media/ folder
export type Media = { kind: 'image' | 'grid' | 'video'; files: string[]; fit?: 'cover' | 'contain' };
export type MapWorkflow = { id: string; name: string; when: string; built: boolean; ai?: AiStep; version?: string; media?: Media; lines?: string[] };
export type MapStep = {
  id: string; name: string; at: [number, number]; who: string; does: string; why: string; takes: string; gives: string;
  built: boolean; core?: boolean; coreWhy?: string; gate?: boolean; later?: string; where?: string;
  shows?: 'message' | 'draft' | 'checks' | 'gate' | 'questions' | 'risk' | 'sent'; notes?: string[]; workflows?: MapWorkflow[];
  media?: Media; lines?: string[]; lesson?: string; runs?: string;
};
export type PlanMap = {
  goal: string; steps: MapStep[]; flows: [string, string, string?][]; back: [string, string, string, string?][];
  layout?: { box?: [number, number]; media?: [number, number]; gap?: [number, number] }; // sizes in px, else the page's own
};
