// What is known of the capabilities a draft asks its client for, from the manual tests of this project and nothing else. A client's word
// (available, unavailable) and evidence that came are different things and are never mixed; a simulated sample says nothing here. No DOM.
import { viewOf } from './session.js';
import { isWork, evidenceOf } from '../workflow/contract.js';

export const CAP_STATES = ['unchecked', 'available', 'unavailable', 'received'];
export function capabilitiesOf(d, p, g = d.graphs[p.graph]) {
  const steps = (g?.nodes ?? []).filter((n) => isWork(n) && n.capability);
  if (!steps.length) return [];
  const runs = (d.testRuns ?? []).filter((r) => r.project === p.id && r.mode === 'manual-mcp').sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1) || b.id.localeCompare(a.id)).map((run) => ({ run, v: viewOf(run) }));
  return steps.map((n) => {
    const base = { step: n.id, stepName: n.name, name: n.capability };
    for (const { run, v } of runs) {
      const said = v.caps?.[n.id];
      if (!said || said.name !== n.capability) continue;
      const wants = evidenceOf(n).filter((e) => e.required).map((e) => `${n.id}.${e.id}`);
      const came = wants.length && wants.every((id) => v.evidence.some((e) => e.id === id && e.status === 'received'));
      return { ...base, state: !said.ok ? 'unavailable' : came ? 'received' : 'available', client: run.client, at: said.at, run: run.id };
    }
    return { ...base, state: 'unchecked' };
  });
}
export const capabilityOf = (d, p, id) => capabilitiesOf(d, p).find((c) => c.step === id) ?? null;
