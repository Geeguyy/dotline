// What dotline itself says to an AI outside is English. Some refusals and checks of the app are still worded in Thai; they pass through here, by the forms the pages know (studio/live/english.js). What a person wrote stays as it is.
import { givenWords, known, testWords } from '../../studio/live/english.js';

/** why one change of a workflow does not hold (architect/change.ts) */
const CHANGE: [RegExp, string][] = [
  [/^แอปไม่มีการแก้ชนิดนี้/, 'There is no change of this kind.'], [/^ไม่มีขั้นนี้ในร่าง/, 'The workflow has no such step.'], [/^ขั้นชนิดนี้แก้ทางแชตไม่ได้/, 'A step of this kind is changed by hand only, on the Workflow page.'],
  [/^ไม่มีช่องนี้ในฟอร์ม/, 'The form has no such input.'], [/^ไม่มีเคสนี้/, 'There is no such test case.'], [/^เคสต้องมีชื่อ/, 'A test case needs a name, and words that must stand in the answer.'],
];
/** a refusal of the app, or what stands in for one whose form nobody foresaw. A name between “ ” is somebody's own and may be in any language */
export const inEnglish = (text: string, otherwise: string): string => (known(text.replace(/“[^”]*”/g, '')) === text.replace(/“[^”]*”/g, '').trim() ? text : known(text) ?? otherwise);
export const changeWhy = (text: string): string => CHANGE.find(([re]) => re.test(text))?.[1] ?? inEnglish(text, 'This does not fit what the tool describes, or something of it is missing.');
/** what a check, a code step or a verdict said */
export const checked = (text: string | null): string | null => (text === null ? null : testWords(text));
/** the answer of a workflow. last: what the last step said stands in its place */
export const given = (text: string, last: boolean): string => givenWords(text, last);
