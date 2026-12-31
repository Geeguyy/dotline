// The follow code: every request gets one (K7Q2-M9XA). It goes back with the answer (x-follow), stands on the job the request made, on its rounds, steps
// and every line of the log, so what a person reads out leads to what happened. It says nothing of who or what it is about.
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';

const LETTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
export const newFollow = (): string => [...crypto.randomBytes(8)].map((b, i) => `${i === 4 ? '-' : ''}${LETTERS[b % LETTERS.length]}`).join('');

const store = new AsyncLocalStorage<string>();
/** everything done inside belongs to this code: a request, or a job in the worker */
export const following = <T>(code: string, work: () => T): T => store.run(code, work);
export const currentFollow = (): string | null => store.getStore() ?? null;
