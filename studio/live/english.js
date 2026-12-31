// English for what the server still says in Thai: the words of the checks and of the older addresses stand in files that may not be changed here. What is known comes from its code or its form; names in quotes are carried over as they are.
// A sentence nobody foresaw is said to be one, never shown as if it were part of the page. No DOM: tested without a browser.
const thai = (t) => /[\u0E00-\u0E7F]/.test(t), bare = (t) => String(t ?? '').replace(/"[^"]*"/g, ''), names = (t) => [...String(t ?? '').matchAll(/"([^"]*)"/g)].map((m) => m[1]);

// what keeping a version finds and the checks of the page do not (server/publish.ts draftOf)
const CANNOT = [
  [/เลือกโน้ตที่มีราคาหรือตัวเลขไว้เทียบ/, 'one of its checks compares with a note that is not in this project'], [/ใส่คำที่|บอกความยาว|เลือกช่องของฟอร์ม|เลือกช่องที่มีเวลา|เขียนว่าให้ AI ดูอะไร|ไม่รู้จักข้อตรวจ/, 'one of its checks is not written in a way the app can use'], [/ยังไม่ได้เลือกว่าตรวจอะไร/, 'it checks nothing yet'],
  [/^agent ของ|^skill /, 'an agent or a Skill it uses is not in this project any more'], [/ให้อ่านโน้ต แต่/, 'it is to read notes, and this project has none yet'], [/ยังไม่ได้บอกว่าให้ AI ทำอะไร|ให้คนทำอะไร/, 'it does not say what to do'], [/ยาวเกิน/, 'its instructions are too long'], [/โมเดล/, 'it names a model this app does not have'],
  [/คำตอบที่ใช้เมื่อทำไม่ได้|เมื่อทำไม่ได้|ข้ามไปขั้น/, 'what happens when it fails is not set yet'], [/แผนก|ไม่อยู่ในบริษัท|ยังไม่อยู่ในโปรเจกต์/, 'the person or department it goes to is not here'], [/tool หรือระบบ|เลือก tool|ปิดระบบ/, 'its tool is not here'], [/ต้องบอกป้าย|ต้องบอกว่าต้องมีอะไร/, 'its rules are not written yet'],
];
const LACK = {
  unbound: ({ step, port }) => `${step}: nothing before it gives ${port ? `“${port}”` : 'what it reads'}.`,
  'wrong-kind': ({ step, port }) => `${step}: ${port ? `“${port}”` : 'an input'} gets another kind of value than it needs.`,
  'condition-unknown': ({ step }) => `${step}: it waits for a label that no step before it gives.`,
  'tool-wanted': ({ step, tool }) => `${step}: its tool ${tool ? `“${tool}” ` : ''}does not exist yet. It has to be made, checked and registered before this step can run.`,
  'tool-spec-refused': ({ tool }) => `The tool ${tool ? `“${tool}” ` : ''}is described in a way that cannot be built.`,
  'missing-tool-definition': ({ step }) => `${step}: it needs a tool that nobody has described yet.`,
  'unknown-tool': ({ step }) => `${step}: it names a tool that is not here.`,
  'output-unsourced': ({ out }) => `The result ${out ? `“${out}” ` : ''}comes from no step.`,
  'outputs-undeclared': () => 'Nothing comes out of this workflow yet: no step gives an answer, and no result is named.',
  'incomplete-workflow': () => 'The workflow gives fewer results than were asked for.',
  'no-cases': () => 'There is no test case yet to try this workflow with.',
  'summary-claims-more-than-the-graph': () => 'The summary speaks of steps or tools that are not in the workflow.',
  'too-many': () => 'The answer held more than the app reads at once, so the rest was left out.',
  'field-blocked': ({ field }) => `The input ${field ? `“${field}” ` : ''}is not complete yet.`,
  'case-cannot-be': () => 'A test case expects an end that this workflow cannot come to with that input.',
  'case-blocked': () => 'A test case could not be kept: it needs a name, its inputs, and what the answer must hold.',
  'where-not-allowed': ({ step }) => `${step}: this kind of step cannot be done by the person’s own AI.`,
  'wrong-port': ({ step }) => `${step}: one of its inputs or results is not written in a way the app can use.`,
  'cannot-run': ({ step, words }) => `${step}: ${CANNOT.find(([re]) => re.test(words))?.[1] ?? 'one of its settings does not fit yet'}.`,
  'wrong-rule': ({ step }) => `${step}: one of its checks is not written in a way the app can use.`,
};
/** one thing that is missing, { code, step, field, words }, in a draft */
export function lackWords(x, draft) {
  if (!thai(bare(x.words))) return x.words;
  const at = draft?.steps?.findIndex((s, i) => (s.id ?? `s${i + 1}`) === x.step) ?? -1, step = at >= 0 ? `Step “${draft.steps[at].name || at + 1}”` : 'A step', said = names(x.words), field = draft?.fields?.find((f) => f.id === x.field)?.name?.replace(/^ช่องที่ (\d+)$/, 'Input $1'), tool = x.code === 'tool-wanted' ? said[1] : said[0];
  return LACK[x.code]?.({ step, words: String(x.words ?? ''), port: x.field, tool, out: draft?.outputs?.find((o) => o.id === x.field)?.name ?? x.field, field }) ?? `${x.step ? step : 'The draft'}: something does not fit yet (${x.code}).`;
}

const OP = { 'add-step': 'Add the step', 'change-step': 'Change the step', 'remove-step': 'Take away the step', 'move-step': 'Move the step', 'add-field': 'Add the input', 'change-field': 'Change the input', 'remove-field': 'Take away the input', 'add-case': 'Add the test case', 'change-case': 'Change the test case', 'remove-case': 'Take away the test case', outputs: 'Set what comes out', requirements: 'Change the requirements' };
// the tools that come with the app have a Thai name on the server
const TOOL = { today: 'Today', extract: 'Take facts out of a text', 'table-lookup': 'Look up in a table', 'compare-numbers': 'Compare numbers', 'text-rule': 'Check a text by rule' };
export const toolName = (id, name) => TOOL[id] ?? name;
const PORT = { text: 'Text', value: 'Value to look for', left: 'Number to check', right: 'Compare with' };
/** the name of an input of a tool: ours in English, that of a tool someone added as it is */
export const portName = (tool, port, name) => (TOOL[tool] && PORT[port]) || name;

/** one line of a change, { op, words }: what would be done, and to what */
export const rowWords = (x) => (!thai(bare(x.words)) ? x.words : `${OP[x.op] ?? 'A change the app does not know'}${names(x.words)[0] ? ` “${names(x.words)[0]}”` : ''}`);

const SAYS = [
  [/^คำสั่งนี้ไม่ได้บอกว่าเป็นของโปรเจกต์ไหน/, 'This did not say which project it is about, so nothing was saved. Reload the page and try again.'],
  [/^มีคนแก้โน้ต|^มีคนแก้หลังจาก/, 'This note was changed since you began to write, so nothing was saved. Your words are kept. Look at the newest version, then approve again.'], [/^แก้ความรู้ที่ใช้จริงได้เฉพาะ/, 'Only the owner of the project approves its notes. Your words are kept in this browser.'], [/เป็นกฎของบริษัท/, 'This note is a rule of the company. The admin decides on it.'], [/^บอกก่อนว่าแก้เพราะอะไร/, 'Say what you changed, and why.'],
  [/^ใส่ชื่อโน้ต/, 'A note needs a title and some words.'], [/^ชื่อโน้ตเป็นชื่อไฟล์/, 'The title of a note has at most 60 characters, no / and no dot at its start.'], [/ทำรุ่น \d+ ของ skill นี้ไปแล้ว/, 'This Skill has a newer version than the one you began on, so nothing was saved. Your words are kept. Look at the newest version, then approve again.'], [/^ข้อความเหมือนรุ่นที่มีอยู่/, 'The words are the same as in the newest version.'], [/^เขียนข้อความของ skill/, 'Write the Skill first.'], [/^ยาวเกิน 8,000/, 'A Skill has at most 8,000 characters.'], [/^skill ของโปรเจกต์นี้อยู่ในรุ่นของ workflow/, 'The Skills of this project belong to the versions of its workflow and are not changed here.'], [/^มีของชื่อเดียวกัน/, 'Another note has its place now. Rename or archive that one first.'],
  [/^แอปกำลังเปิด/, 'dotline is starting. Try again in a moment.'], [/^ยังไม่ได้เข้าสู่ระบบ/, 'You are signed out. Sign in again.'], [/^เซิร์ฟเวอร์มีปัญหา/, 'The server had a fault. Try again; if it stays, look in the window where dotline was started.'],
  [/^ไม่พบโปรเจกต์/, 'There is no such project here.'], [/^คุณยังไม่ได้อยู่ในโปรเจกต์/, 'You are in no project yet.'], [/พักอยู่|^โปรเจกต์นี้พัก/, 'This project is paused.'], [/^สิทธิ์ /, 'Your role in this project does not allow this.'],
  [/^ใส่ชื่อโปรเจกต์/, 'Give the project a name of at most 60 characters.'], [/^บอกหนึ่งประโยค/, 'Say in at most 160 characters what the project is for.'], [/^สร้างโปรเจกต์ไม่สำเร็จ|^สร้างโฟลเดอร์/, 'The project could not be made. Nothing was created. Try again.'], [/^บันทึกไม่ได้/, 'It could not be saved: the folder may not be writable, or the disk is full.'],
  [/^ข้อมูลที่ส่งมาใหญ่เกินไป/, 'That is too long to send at once.'], [/^เขียนก่อนว่า/, 'Write what you want first.'], [/^ยังไม่มีร่าง/, 'There is no draft to change yet. Describe the workflow first.'], [/^Architect ตอบไม่ตรง/, 'The Architect answered in a form the app cannot read. Nothing was changed. Try again.'],
  [/^ร่างเปลี่ยนไป/, 'The draft changed in the meantime, so nothing was changed. Ask again.'], [/^เอาคืนได้ครั้งเดียว/, 'Only the last change can be taken back, once.'], [/^การแก้นี้ปิดไปแล้ว|^แก้ไปแล้ว/, 'This proposal was decided already.'], [/^ไม่พบการแก้นี้/, 'This project has no such proposal.'],
  [/^Claude ไม่ตอบ: หมดเวลา|หมดเวลา/, 'The AI did not answer in time. Nothing was changed.'], [/^(Claude|Codex) (?:ไม่ตอบ|ตอบไม่ได้|ตอบ)/, 'The AI could not answer. Nothing was changed.'], [/^บัญชี Claude ของเครื่องนี้ปิดอยู่/, 'No real calls were given to Claude when the app was started.'], [/^บัญชี Codex ของเครื่องนี้ปิดอยู่/, 'No real calls were given to Codex when the app was started.'], [/^เรียก Claude จริงครบ/, 'The real calls given to Claude are used up.'], [/^เรียก Codex จริงครบ/, 'The real calls given to Codex are used up.'], [/^อ่านจำนวนครั้ง/, 'The count of real calls cannot be read, so no AI is asked.'],
  [/^ครบ \d+ ครั้งที่ถาม AI/, 'This message used all the calls it may make.'], [/ไม่มี model/, 'The provider does not offer this model.'], [/ไม่มี effort/, 'This model does not offer that effort.'], [/^โควตา|^ครบโควตา|^เกินโควตา/, 'The limit of this company is reached.'],
  [/^skill ต้องมีไฟล์/, 'A Skill needs a file named SKILL.md.'], [/skill/, 'This Skill cannot be read: a file is missing, empty, too long or badly named. Nothing was sent.'], [/^งานที่เล่ายาว/, 'The description is too long. Nothing was sent.'], [/^เบราว์เซอร์นี้เข้าเป็นคนอื่น/, 'Somebody else signed in in another tab. Load this page again.'], [/^บริษัทนี้ถูกพัก/, 'This company is paused.'],
  // the talk, its checks, and a run of the tests
  [/^(?:Claude|OpenAI) API ตอบ|^(?:Claude|OpenAI) API หยุด|^(?:Claude|OpenAI) API ไม่ได้ตอบ|^OpenAI API ปฏิเสธ|^AI ตอบไม่ครบ/, 'The AI gave no complete answer. Nothing was changed. Press Retry.'], [/^Codex พยายามใช้เครื่องมือ/, 'The AI tried to use a tool that is off here, so its answer was thrown away. Press Retry.'], [/^อ่านรายการ model|^codex debug models/, 'The list of models could not be read. A Platform Admin checks the provider on AI Connection.'],
  [/ไม่มีคำตอบที่อัดไว้|^ไม่รู้ว่าจะหาคำตอบที่อัดไว้/, 'This copy answers from recorded answers, and there is none for these words. Choose a connected AI, then try again.'], [/^ยังถาม AI จริงไม่ได้|^ตัวแทนในเครื่อง/, 'No AI is connected that can do this. A Platform Admin connects one on AI Connection.'], [/^ไม่มียี่ห้อหรือทางนี้/, 'This AI cannot be chosen here. Choose another one beside the message.'],
  [/^ร่างใหญ่เกิน/, 'The workflow is too large to change in one message. Change its steps by hand on the canvas.'], [/^ไม่มีเคสที่ไม่ผ่าน/, 'No test case failed, so there is nothing to mend. Run the tests first.'], [/^ไม่มีขั้นนี้ในร่าง/, 'This step is no longer in the workflow. Reload the page.'], [/^เลือกช่องของฟอร์ม/, 'Choose an input that the workflow has.'], [/ยังไม่ได้ลงทะเบียนในบริษัทนี้/, 'This tool is not registered in this company, or it is switched off. Choose another tool for the step.'],
  [/^workflow นี้ไม่มีขั้นที่ตรวจ/, 'No step checks the answer yet. Add a check to a step, then test again.'], [/^เคสนี้ใส่ไม่ครบ/, 'The test case does not fill every input. Fill it, then test again.'], [/^ทดสอบตอนนี้ไม่ได้/, 'It cannot be tested now. Look at what the workflow still lacks on Overview.'], [/^ลอง \d+ ครั้ง AI ไม่ตอบ/, 'The AI did not answer after several tries. Try again later.'], [/^ข้อมูลที่ต้องส่งให้ AI ยาว/, 'What this step sends to the AI is too long. Use a shorter input.'],
  // files, and requests of an old page
  [/^ไฟล์ใหญ่เกิน/, 'The file is larger than this input takes. Choose a smaller one.'], [/^ไฟล์ว่าง/, 'The file is empty. Choose another one.'], [/^ไม่พบไฟล์|^เลือกไฟล์อีกครั้ง|^ไฟล์นี้ใช้กับงานอื่น|^ไฟล์ที่ให้มาในช่อง/, 'The file is not there any more. Choose it again.'], [/^ช่องนี้รับ/, 'This input takes another kind of file.'], [/^ที่ว่างในเครื่องเหลือน้อย/, 'This computer has little room left, so no file is taken. Tell the owner of the app.'],
  [/^กำลังกู้คืนข้อมูล/, 'The data is being restored. Wait a moment, then try again.'], [/^ไม่พบคำสั่งนี้|^คำขอมาจากเว็บอื่น|^ต้องส่งเป็น|^คำขอไม่ได้บอก|^รหัสคำขอ/, 'This page and the server do not fit together any more. Reload the page, then try again.'], [/^ตั้งใช้จริงและย้อนรุ่นได้เฉพาะ|^หน้านี้เป็นของ/, 'Your role cannot do this. The owner of the project can.'], [/^ตั้งรหัสผ่านของคุณเอง/, 'Set your own password first.'],
  [/^โปรเจกต์นี้อยู่นอกโฟลเดอร์|^ตรงนี้เป็นลิงก์|^ที่ตรงนี้เป็นโฟลเดอร์|^เขียนไฟล์ของโปรเจกต์ไม่ได้|^ย้ายไฟล์ไม่ได้/, 'The files of this project cannot be written here, so nothing was saved. Tell the owner of the app.'], [/^มีโฟลเดอร์ชื่อเดียวกัน/, 'A folder with this name is there already. Rename or move it first.'], [/^ชื่อนี้ใช้ไม่ได้/, 'This name cannot be used. Take a shorter one with no / and no dot at its start.'], [/^ไฟล์นี้ถูกเอาออก|^ไม่มีชิ้นนี้/, 'This was taken away in the meantime. Reload the page.'], [/^บันทึกไว้แล้ว/, 'What is saved stays as it is. Save a new version instead.'], [/^ยาวเกิน/, 'That is too long. Shorten it, then try again.'],
];
/** the last words, for a reason nobody foresaw: what holds, and what a person can do */
const UNKNOWN = 'This could not be done, and nothing was changed. Reload the page and try once more. If it stays, tell the owner of the app what you pressed.';
/** a refusal of the server in English, or null when nobody foresaw it */
export function known(text) {
  const t = String(text ?? '').trim();
  return !thai(bare(t)) ? t : SAYS.find(([re]) => re.test(t))?.[1] ?? null;
}
/** a refusal of the server */
export const say = (text) => known(text) ?? UNKNOWN;

// what the checks and the verdict of a test say (server/steps/rules.ts, server/evals.ts): each piece by its form, and what a person or an AI wrote stays as it is
const MONTHS = { มกราคม: 'January', กุมภาพันธ์: 'February', มีนาคม: 'March', เมษายน: 'April', พฤษภาคม: 'May', มิถุนายน: 'June', กรกฎาคม: 'July', สิงหาคม: 'August', กันยายน: 'September', ตุลาคม: 'October', พฤศจิกายน: 'November', ธันวาคม: 'December' }, DAYS = { จันทร์: 'Monday', อังคาร: 'Tuesday', พุธ: 'Wednesday', พฤหัสบดี: 'Thursday', ศุกร์: 'Friday', เสาร์: 'Saturday', อาทิตย์: 'Sunday' };
const DATE = String.raw`(\d{1,2}) (${Object.keys(MONTHS).join('|')}) (\d{4})`, DAY = String.raw`วัน(${Object.keys(DAYS).join('|')})`, dateOf = (d, m, y) => `${d} ${MONTHS[m]} ${Number(y) - 543}`;
/** what the tool “Get today’s date” gives (server/steps/builtIn.ts), and the names of its three facts, as an English page says them. Only its own lines: a text a person wrote stands as it is */
export const FACT = { วันที่: 'Date', วัน: 'Day', เวลา: 'Time' };
const dateWords = (line) => line.replace(new RegExp(`^${DATE} ${DAY} (\\d{2}:\\d{2})$`), (_, d, m, y, day, t) => `${dateOf(d, m, y)}, ${DAYS[day]}, ${t}`).replace(new RegExp(`^วันที่: ${DATE}$`), (_, d, m, y) => `Date: ${dateOf(d, m, y)}`).replace(new RegExp(`^วัน: ${DAY}$`), (_, day) => `Day: ${DAYS[day]}`)
  .replace(/^(วันที่|วัน|เวลา): (?=[\x20-\x7e]+$)/, (_, k) => `${FACT[k]}: `);
/** a fact as an English page shows it: { name, value } */
export const factWords = (f) => { const line = dateWords(`${f.name}: ${f.value}`), name = FACT[f.name] ?? f.name; return { name, value: FACT[f.name] && line.startsWith(`${name}: `) ? line.slice(name.length + 2) : f.value }; };
/** what went into a step, for a person: the message without the orders the app itself gives every AI */
export const sentWords = (text) => String(text ?? '').replace(/^คำสั่งระบบ:\n[^]*?\n\nข้อความที่ส่ง:\n/, '').replace(/\[คำสั่งของ agent “[^”]*” รุ่น \d+ เป็นของแอป ไม่แสดง\]/g, '[Orders of an agent of the app, not shown]').replace(/^ร่าง:$/m, 'Draft:').split('\n').map(dateWords).join('\n');
const TEST = [
  [/^ข้อตรวจไม่ผ่าน: /, 'A check did not pass: '], [/^โน้ตที่ใช้: /, 'Notes used: '], [/^บัญชี Claude ในเครื่อง$/, 'Claude account on this computer'], [/^บัญชี Codex ในเครื่อง$/, 'Codex account on this computer'], 
  [/^ผลลัพธ์ที่ประกาศไว้ว่างเปล่า: /, 'A declared output came out empty: '], [/^AI ตอบว่าง$/, 'The AI gave an empty answer'], [/^ผล: ยังไม่ได้ตัดสิน$/, 'Result: not decided'], [/^ผล: ผ่าน$/, 'Result: passed'], [/^ผล: ไม่ผ่าน$/, 'Result: not passed'], [/^([^:]+): ยังว่างอยู่$/, '$1 is empty'], [/^เคสนี้ใส่ไม่ครบตามฟอร์ม: (.*) ยังว่างอยู่$/, 'The case does not fill the form: $1 is empty'],
  [/^มีคำที่ห้ามใช้: (.*) จึงส่งให้คนอ่าน$/, 'It has words that are not allowed: $1. A person reads it'], [/^มีคำที่ห้ามใช้: /, 'It has words that are not allowed: '], [/^ไม่พบคำที่ห้ามใช้$/, 'No word that is not allowed'], [/^ไม่มีคำที่ต้องมี: /, 'It lacks words it must have: '], [/^มีคำที่ต้องมีครบ (\d+) คำ$/, 'It has all the words it must have ($1)'],
  [/^(\d+) ตัวอักษร สั้นกว่า (\d+)$/, '$1 characters, shorter than $2'], [/^(\d+) ตัวอักษร ยาวเกิน (\d+)$/, '$1 characters, more than $2'], [/^(\d+) ตัวอักษร \(ไม่เกิน (\d+)\)$/, '$1 characters, at most $2'], [/^ร่างว่าง$/, 'The answer is empty'], [/^ยังไม่ได้กรอก: /, 'Not filled in: '], [/^กรอกครบ$/, 'All filled in'],
  [/^อ้างโน้ตที่ไม่มีอยู่: /, 'It names notes that are not there: '], [/^อ้างโน้ตที่มีอยู่จริง: /, 'It names notes that are there: '], [/^คำตอบไม่ได้บอกว่ามาจากโน้ตไหน$/, 'The answer does not say which note it is from'],
  [/^(?:ราคา|ตัวเลข) (.*) ไม่มีในโน้ต "(.*)"$/, '$1 is not in the note “$2”'], [/^(?:ราคา|ตัวเลข) (.*) มีในโน้ต "(.*)"$/, '$1 is in the note “$2”'], [/^ไม่พบโน้ต "(.*)" ที่ใช้เทียบ$/, 'The note “$1” is not there to compare with'],
  [/^เลข (.*) ไม่มีในสิ่งที่ส่งมา.*$/, 'The number $1 is not in what was sent in'], [/^เลข (.*) ตรงกับที่ส่งมา$/, 'The number $1 is as it was sent in'], [/^ไม่มีคำว่า /, 'It lacks '], [/^มีคำว่า /, 'It has '], [/^ไม่ได้ติดป้าย /, 'It was not given the label '], [/^ได้คำตอบ: /, 'The answer: '],
  [/^ถามกลับก่อน: /, 'It asked first: '], [/^ไม่ได้ถามกลับ ตอบไปเลย: /, 'It did not ask first. The answer: '], [/^ไม่ได้ถามกลับ /, 'It did not ask first. '], [/^เคสนี้ใส่ไม่ครบตามฟอร์ม: /, 'The case does not fill the form: '], [/^ไม่มีข้อตรวจไหนจับได้$/, 'No check caught it'], [/^workflow นี้ไม่มีขั้นที่ตรวจคำตอบ$/, 'No step of this workflow checks the answer'],
  [/^หยุดที่ขั้น "([^"]*)": /, 'It stopped at “$1”: '], [/^ไม่ผ่าน: /, 'Not passed: '], [/^ผ่าน: /, 'Passed: '], [/^รอคนอ่าน$|^รอคนทำขั้นนี้$/, 'Waits for a person'], [/^จากโน้ต /, 'From the notes '], [/^ไม่มีข้อตรวจ$/, 'Nothing to check'], [/^ข้อมูลครบ$/, 'Nothing is missing'], [/^ขาดข้อมูล (\d+) อย่าง$/, '$1 things are missing'], [/^ตอบคำถามแล้ว$/, 'The questions were answered'],
];
export function testWords(text) {
  return String(text ?? '').split('\n').map((line) => dateWords(line).split(' · ').map((x) => { for (const [re, to] of TEST) if (re.test(x)) return testWords.rest(x.replace(re, to)); return x; }).join(' · ')).join('\n');
}
testWords.rest = (x) => { const m = /^(It did not ask first\. |It stopped at “[^”]*”: |The case does not fill the form: |Not passed: |Passed: )([\s\S]*)$/.exec(x); return m ? m[1] + testWords(m[2]) : x; };
/** the line of a check that did not pass, or '' */
export const failLine = (output) => testWords(String(output ?? '').split('\n').find((l) => /^(?:ไม่ผ่าน|Not passed): /.test(l)) ?? '');
/** why a case of a round did not pass. One kept without a reason takes it from the check of its own that failed */
export const whyWords = (c, done) => testWords(c.why) || done.filter((x) => x.n === c.n).map((x) => failLine(x.output)).find(Boolean) || '';
