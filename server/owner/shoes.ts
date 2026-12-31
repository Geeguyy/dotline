// The owner of the app may stand in the shoes of a person of the test room (lab.ts), and of nobody else. What they press there is written in the log under that person's name,
// as it would be for the person, together with who it really was: audit.ts asks here, so no place that writes a row has to pass it on.
import { AsyncLocalStorage } from 'node:async_hooks';

const store = new AsyncLocalStorage<number>();
/** everything done inside was really pressed by this owner */
export const reallyBy = <T>(owner: number, work: () => T): T => store.run(owner, work);
export const whoReally = (): number | null => store.getStore() ?? null;
