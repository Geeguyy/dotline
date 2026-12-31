// The abilities of a company as somebody's own AI meets them: one for each app with a release in use. A capability is the release that is live now; its form has a number (schemaVersion) that goes up only
// when somebody who has the old form can no longer be served (../publish.ts), and a client that still has the old one is refused rather than guessed for.
import { isPaused, visibleProjects } from '../access.ts';
import type { User } from '../auth.ts';
import type { AppContext } from '../context.ts';
import { whyNotOpen } from '../front.ts';
import { MOST_LONG, MOST_SHORT } from '../forms.ts';
import { MAX_MESSAGE } from '../jobs.ts';
import type { Project } from '../project.ts';
import { getLive, getVersion, type Form, type Version } from '../versions.ts';
import { mayByMcp } from './grants.ts';
import { handedShape, readHere } from './handed.ts';

export type Capability = { id: string; name: string; about: string; releaseId: string; schemaVersion: number; trial: boolean; scope: string; inputs: object };
export const scopeOf = (app: string): string => `capability:${app}:run`;
export const BRAIN = 'brain:read', EVERY_APP = 'capability:*:run';
/** does a key with these scopes open this app? One that was made for every app also opens those that are opened to its person later; what they may use at that moment is asked besides (run.ts) */
export const opens = (scopes: string[], app: string): boolean => scopes.includes(EVERY_APP) || scopes.includes(scopeOf(app));

/** what goes in, as a client reads it: names of fields are ids; what people call them stands in the description, as they wrote it */
export function inputsOf(version: Version | undefined, session = false): object {
  const form = version?.form;
  if (!form) return { type: 'object', additionalProperties: false, required: ['message'], properties: { message: { type: 'string', maxLength: MAX_MESSAGE, description: 'The whole message of the customer, word for word.' } } };
  const one = (f: Form['fields'][number]) => {
    const said = [f.name, f.help].filter(Boolean).join(' · ');
    if (f.kind === 'choice') return { type: 'string', enum: (f.options ?? []).map(([v]) => v), description: `${said}. ${(f.options ?? []).map(([v, words]) => `${v} = ${words}`).join('; ')}` };
    if (f.kind === 'number') return { type: 'number', ...(f.min !== undefined ? { minimum: f.min } : {}), ...(f.max !== undefined ? { maximum: f.max } : {}), description: said };
    if (f.kind === 'file') {
      const sent = { type: 'string', description: `${said}. A file (${f.accept}): call file_slot for this field, send the file to the address it gives, and put the file_id here.` };
      if (session) return handedShape(f, said); if (readHere(version!, f)) return sent; // a step of dotline works on it: the file has to come
      const own = handedShape(f, said); return { anyOf: [own, sent], description: `${own.description} Only when the person wants dotline to keep the file itself: call file_slot and put the file_id here.` };
    }
    return { type: 'string', maxLength: Math.min(f.max ?? Infinity, f.kind === 'long' ? MOST_LONG : MOST_SHORT), description: said };
  };
  return { type: 'object', additionalProperties: false, required: form.fields.filter((f) => f.must).map((f) => f.id), properties: Object.fromEntries(form.fields.map((f) => [f.id, one(f)])) };
}
export const schemaOf = (version: Version): number => version.schemaVersion ?? version.form?.schema ?? 1;

export function capabilityOf({ db }: AppContext, project: Project): Capability | null {
  if (whyNotOpen(db, project)) return null;
  const live = getLive(db, project.workflowDir), version = getVersion(project.workflowDir, live.version);
  return { id: project.id, name: project.name, about: project.about, releaseId: live.version, schemaVersion: schemaOf(version), trial: live.trial === true, scope: scopeOf(project.id), inputs: inputsOf(version) };
}
/** what this person may run from their own AI now. context: of their company */
export const capabilitiesFor = (context: AppContext, user: User): Capability[] =>
  visibleProjects(context.db, user, context.projects()).filter((p) => !isPaused(context.db, p.id) && mayByMcp(context.db, user, p.id)).flatMap((p) => capabilityOf(context, p) ?? []);
