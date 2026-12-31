// The harness digest of this checkout (docs/lab-link/CONTRACT.md section 2): which code runs an agent or a team here. Worked out by the very function of the shared checker, so that Lab and this app can never
// count it two ways. The files only change with the code, so it is worked out once for each start.
import path from 'node:path';
// @ts-expect-error: a plain .mjs of the shared contract, without types
import { harnessDigest } from '../../../docs/lab-link/check-link.mjs';

export const REPO = path.resolve(import.meta.dirname, '..', '..', '..');
let known: string | null = null;
export const harnessDigestOf = (root: string = REPO): string => harnessDigest(root) as string;
/** this checkout's, once */
export const harnessHere = (): string => (known ??= harnessDigestOf());
