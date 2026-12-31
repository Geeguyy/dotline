// The file a test case holds. It lies in the project's own folder, case-files/<16 letters of its sha256>.<kind>, so it goes wherever the project goes, and the case names it: files: { field: { id, name, bytes } }.
// Written once and never changed: the same file given twice is one file, and one whose content is no longer what its name says is not used.
import fs from 'node:fs';
import path from 'node:path';
import type { Project } from './project.ts';
import { copyFile } from './local/run.ts';
import { shaOfFile } from './local/allow.ts';
import { kindOf, TYPES, type Accept } from './uploads.ts';

export type CaseFile = { id: string; name: string; bytes: number };
export const CASE_FILES = 'case-files', MOST_CASE_FILE = 10 * 1024 ** 2;
const ID = /^[0-9a-f]{16}\.([a-z0-9]{3,4})$/;
export const caseFilePath = (project: Pick<Project, 'dir'>, id: string): string | null => (ID.test(id) ? path.join(project.dir, CASE_FILES, id) : null);

/** the bytes at `from` become a file of the project; gives the id a case keeps */
export function keepCaseFile(project: Pick<Project, 'dir'>, from: string, sha256: string, kind: string): string {
  const id = `${sha256.slice(0, 16)}.${kind}`, to = caseFilePath(project, id) as string, dir = path.dirname(to);
  if (fs.lstatSync(dir, { throwIfNoEntry: false })?.isSymbolicLink()) throw new Error('case-files is a link');
  if (!fs.existsSync(to)) copyFile(from, to);
  return id;
}
/** is the file of a case there, whole, and of the sort the field takes? */
export async function caseFileFits(project: Pick<Project, 'dir'>, file: CaseFile | undefined, accept: Accept): Promise<boolean> {
  const at = file ? caseFilePath(project, file.id) : null;
  if (!at || !fs.lstatSync(at, { throwIfNoEntry: false })?.isFile()) return false;
  const head = Buffer.alloc(4096), fd = fs.openSync(at, 'r'), n = fs.readSync(fd, head, 0, 4096, 0);
  fs.closeSync(fd);
  const kind = kindOf(head.subarray(0, n));
  return kind !== null && TYPES[kind].of === accept && (await shaOfFile(at)).startsWith(file!.id.slice(0, 16));
}
