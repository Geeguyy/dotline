// Everything the app needs, made once when it starts. It names no project: outside a request or a job there is none,
// so nothing can quietly work on "the first one". A request handler gets the same plus its own project.
import type { CompanyFile } from './companies.ts';
import type { Config } from './config.ts';
import type { Db } from './db.ts';
import type { Lane } from './local/lane.ts';
import type { Llm } from './llm.ts';
import type { LeftOut, Project } from './project.ts';

export type AppContext = {
  config: Config;
  db: Db;
  companies: CompanyFile[];    // the companies that have a file (companies.ts), as they were when the app started; what is in SQL is the truth
  llm: Llm;
  projects: () => Project[];   // every project folder
  leftOut: () => LeftOut[];    // the folders beside them that are not opened, and why
  brainGroup?: string;         // who may ask Brain about fewer projects than the company has: their recorded answers are kept apart (brainScope.ts askingFor)
  lane: Lane;                  // work of the machine, beside the worker of the queue (local/lane.ts)
  queue: { kick: () => void; idle: () => Promise<void> };
};

export type Context = AppContext & {
  project: Project;   // the project this request or job is about
  door?: 'mcp';       // the job came from a person's own AI, which answers its steps (capability/); without it: the web page
  keyId?: string;     // and the key it came with
  batch?: string;     // the job is a row of this batch (batch.ts): the rows of its own batch that wait do not stand in its way
  mending?: true;     // the project is paused, and one of its builders mends it meanwhile (app.ts): it still takes no job
  trial?: true;       // the jobs meant are trial jobs (trial.ts); without it they do not exist here
};
