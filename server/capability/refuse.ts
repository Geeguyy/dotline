// Why a call of an AI outside is refused. The client reads a code, one line for itself, and the reason to pass on to its person. The code also stands in the row of the call (mcp_calls.rule), so that the pages can count it.
import { Refusal } from '../util.ts';
import { inEnglish } from './english.ts';

export const RULES = {
  key_unknown: 'This key is not known. Ask the person for a new one.',
  key_revoked: 'This key was revoked. Stop, and ask the person for a new key.',
  key_expired: 'This key has run out. Ask the person for a new key.',
  account_closed: 'The account of this key is closed. Stop.',
  no_scope: 'This key does not open this app. Call apps_list to see what it opens.',
  door_closed: 'The company has not opened this app for use from the person\'s own AI. They can still use it in dotline, or ask their admin.',
  not_found: 'There is nothing here by that id that this person may use.',
  app_paused: 'The app is paused by the company. Nothing is lost; try again when it is open.',
  app_closed: 'The app takes no new jobs now.',
  schema_old: 'The form of this app has changed. Call apps_list again and use the schema_version and the inputs it gives.',
  bad_input: 'Some inputs cannot be used. Correct them and call again.',
  bad_answer: 'The answer does not fit answer_schema. Correct it and submit the same turn again.',
  too_big: 'Too much at once: at most 256 KB.',
  out_of_order: 'This is not the turn that is due. Call step_next and submit the turn it gives.',
  already_submitted: 'This turn was submitted before. Call job_status to see where the job stands.',
  not_waiting: 'The job is not waiting for this. Call job_status to see where it stands.',
  not_decided: 'No result yet: a person must read it and decide in dotline. You cannot decide for them.',
  not_this_answer: 'The words of this job were recorded for another message, so they are no answer to this one. There is nothing to hand over. Do not make one up.',
  limit_full: 'The limit set by the company is used up. The person can try later or ask their admin.',
  too_fast: 'Too many calls in one minute with this key. Wait a minute.',
  unknown_tool: 'There is no such tool. Nothing here approves, sends or deletes.',
  not_allowed: 'This cannot be done now.',
  // of the Engineering tools (engineer.ts)
  PROJECT_REQUIRED: 'Say which project.', PROJECT_NOT_FOUND: 'This person has no project by that id.', SCOPE_DENIED: 'This key does not open this.', STALE_REVISION: 'The draft is not the one you read. Read it again.', INVALID_GRAPH: 'The graph does not hold together.',
  MISSING_CAPABILITY: 'Something this workflow needs is missing.', APPROVAL_REQUIRED: 'A person has to decide this in dotline.', NOT_FOUND: 'There is nothing by that id.', BAD_INPUT: 'Something in the call cannot be used.', REQUEST_REUSED: 'This request_id was used for something else.', OVER_BUDGET: 'This may make more calls than you allowed.', NOT_SUPPORTED: 'dotline cannot do this.', BUSY: 'Something is still going on in this project.', NOT_ALLOWED: 'This cannot be done now.',
} as const;
export type RuleId = keyof typeof RULES;

export class McpRefusal extends Refusal {
  rule: RuleId; english: string;
  /** person: for the person · english: more exact than the line of the rule, when there is more to say */
  constructor(rule: RuleId, person: string, english: string = RULES[rule], status = 409) { super(inEnglish(person, RULES[rule]), status); this.rule = rule; this.english = english; }
}

/** what the rest of the app refuses, in a rule of this list. Its words go to the person in English; the names of the fields go to the client */
export function asRule(error: Refusal): McpRefusal {
  if (error instanceof McpRefusal) return error;
  const rule: RuleId = error.status === 404 ? 'not_found' : error.status === 429 ? 'limit_full' : error.status === 413 ? 'too_big' : error.status === 400 ? 'bad_input' : 'not_allowed';
  const fields = (Array.isArray(error.more.problems) ? error.more.problems as { field: string; why: string }[] : []).map((p) => p.field);
  return new McpRefusal(rule, error.message, fields.length ? `${RULES[rule]} Fields: ${fields.join(', ')}.` : RULES[rule], error.status);
}
/** the text a client gets for a refusal */
export const refusalText = (r: McpRefusal): string => JSON.stringify({ refused: r.rule, message: r.english, tell_the_person: r.message });
