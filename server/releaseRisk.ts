// How risky is it to put one version in the place of another? Worked out by code from the two versions alone: no AI, no database, no guess.
// High = a second person must look (releasePolicy.ts): something that checks or stops the work is gone, a limit is wider, a rule is looser,
// another AI checks or by another rule, or something changed that code cannot judge. Everything else: a draft instruction, the AI that drafts, a note's text, more checks among it, is normal: the workflow owner delivers alone.
import type { FlowStep } from './project.ts';
import { WAYS } from './ai/types.ts';
import { agentChanges, flowRisks } from './flowDiff.ts';
import type { PlanMap } from './plan.ts';
import { stepName } from './versionDiff.ts';
import { aiFor, maxRoundsOf, stepOn, type InfoRule, type Version, type WorkflowConfig } from './versions.ts';

// compared: false = the first version, so there was nothing to compare and the reasons say nothing
export type Risk = { level: 'high' | 'normal'; reasons: string[]; compared: boolean };

// every setting this file knows how to read. A new one that nobody taught it is "cannot be explained", never "fine"
const KNOWN: Record<keyof WorkflowConfig, true> = {
  prompt: true, banned: true, maxLength: true, aiCheck: true, aiRule: true, model: true, effort: true, ai: true, steps: true,
  infoRules: true, riskWords: true, calmWords: true, strictPrompt: true, strictRule: true, cite: true, maxRounds: true, agents: true,
};
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const gone = (before: string[] = [], after: string[] = []) => before.filter((x) => !after.includes(x));
/** the AI that stops a bad answer, in words. A version may name it, or leave it to its one model: then changing that model changes the checker too */
const checker = (config: WorkflowConfig): string => { const { model, effort, route } = aiFor(config, 'judge'); return `${model} effort ${effort} ${route ? `ทาง ${WAYS[route.way]} (${route.brand})` : 'ทางหลักของเครื่อง'}`; };
/** words that were there and are now blank, or next to nothing: the instruction is gone, whatever is left */
const LEAST = 20;
const emptied = (before = '', after = ''): boolean => { const [was, now] = [before, after].map((t) => [...t.trim()].length); return was > 0 && (now === 0 || (was >= LEAST && now < LEAST)); };
const CANNOT_TELL = 'โค้ดบอกไม่ได้ว่าเข้มขึ้นหรือหลวมลง';

/** the rules that ask the customer back: a rule taken out, fewer words that call it, or another way to be satisfied */
function askingRules(before: InfoRule[] = [], after: InfoRule[] = []): string[] {
  const left = [...after];
  return before.flatMap((rule) => {
    const at = left.findIndex((r) => r.ask === rule.ask || (same(r.when, rule.when) && r.has === rule.has));
    if (at < 0) return [`เอากฎถามกลับออก: "${rule.ask}"`];
    const [now] = left.splice(at, 1), words = gone(rule.when, now.when);
    return [
      ...(words.length ? [`"${rule.ask}" ไม่ถามแล้วเมื่อลูกค้าพูดถึง ${words.join(', ')}`] : []),
      ...(now.has !== rule.has ? [`แก้วิธีดูว่าข้อมูลครบของ "${rule.ask}" ${CANNOT_TELL}`] : []),
    ];
  });
}

/** from: the version in use; null = none yet, so there is nothing to take away · flow: the project's steps, in order · map: the names of the steps */
export function riskOf(from: Version | null, to: Version, flow: FlowStep[], map: PlanMap | null): Risk {
  const own = flowRisks(from, to);
  if (own) return { level: own.length ? 'high' : 'normal', reasons: own, compared: from !== null };
  const reasons: string[] = [];
  if (!flow.some((s) => s.kind === 'gate')) reasons.push('ผังไม่มีด่านที่คนตัดสินก่อนใช้คำตอบ');
  if (from) {
    const a = from.config, b = to.config, on = (kind: FlowStep['kind']) => { const at = flow.find((s) => s.kind === kind)?.mapStep; return Boolean(at && stepOn(a, at) && stepOn(b, at)); };
    for (const target of Object.keys(a.steps ?? {}).sort()) if (stepOn(a, target) && !stepOn(b, target)) reasons.push(`ปิดขั้น "${stepName(map, target)}"`);
    if (a.aiCheck && !b.aiCheck) reasons.push('ปิดการให้ AI ตรวจความหมาย');
    if (a.cite && !b.cite) reasons.push('ไม่ตรวจที่มาของแต่ละประโยคแล้ว');
    const words = gone(a.banned, b.banned);
    if (words.length) reasons.push(`เอาคำต้องห้ามออก: ${words.join(', ')}`);
    if (b.maxLength > a.maxLength) reasons.push(`ให้คำตอบยาวขึ้น จาก ${a.maxLength} เป็น ${b.maxLength} ตัวอักษร`);
    if (maxRoundsOf(b) > maxRoundsOf(a)) reasons.push(`ให้แก้ซ้ำได้มากขึ้น จาก ${maxRoundsOf(a)} เป็น ${maxRoundsOf(b)} รอบ`);
    if (emptied(a.prompt, b.prompt)) reasons.push('คำสั่งร่างเหลือแทบว่าง');
    if (a.aiCheck && b.aiCheck) {
      const [was, now] = [checker(a), checker(b)];
      if (was !== now) reasons.push(`เปลี่ยน AI ที่ตรวจ จาก ${was} เป็น ${now}`);
      if (a.aiRule !== b.aiRule) reasons.push(emptied(a.aiRule, b.aiRule) ? 'กฎของ AI ที่ตรวจเหลือแทบว่าง' : `แก้กฎของ AI ที่ตรวจ ${CANNOT_TELL}`);
      if (a.strictRule && a.strictRule !== b.strictRule) reasons.push(emptied(a.strictRule, b.strictRule) ? 'เอากฎตรวจของทางเข้มออก หรือเหลือแทบว่าง' : `แก้กฎตรวจของทางเข้ม ${CANNOT_TELL}`);
    }
    for (const c of agentChanges(from, to)) reasons.push(`เปลี่ยน ${c.label} จาก${c.before} เป็น${c.after} ${CANNOT_TELL}`);
    if (emptied(a.strictPrompt, b.strictPrompt)) reasons.push('เอาคำสั่งเพิ่มของทางเข้มออก หรือเหลือแทบว่าง');
    if (on('info-check')) reasons.push(...askingRules(a.infoRules, b.infoRules));
    if (on('risk-sort')) {
      const risky = gone(a.riskWords, b.riskWords), calm = gone(b.calmWords, a.calmWords);
      if (risky.length) reasons.push(`คำที่ไม่ส่งไปทางเข้มแล้ว: ${risky.join(', ')}`);
      if (calm.length) reasons.push(`คำที่ถือว่าเป็นคำถามธรรมดาเพิ่ม: ${calm.join(', ')}`);
    }
    const notes = Object.keys(from.notes).filter((name) => !to.notes[name]);
    if (notes.length) reasons.push(`เลิกให้ AI อ่านโน้ต: ${notes.join(', ')}`);
    const bare = Object.keys(from.notes).filter((name) => to.notes[name] && emptied(from.notes[name].text, to.notes[name].text));
    if (bare.length) reasons.push(`โน้ตเหลือแทบว่าง: ${bare.join(', ')}`);
    const strange = [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((k) => !(k in KNOWN) && !same((a as Record<string, unknown>)[k], (b as Record<string, unknown>)[k]));
    if (strange.length) reasons.push(`มีค่าที่เปลี่ยนแต่แอปอธิบายไม่ได้: ${strange.join(', ')}`);
  }
  return { level: reasons.length ? 'high' : 'normal', reasons, compared: from !== null };
}
