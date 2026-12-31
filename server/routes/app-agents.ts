// The addresses of the app's own agents (../appAgents/): the owner of the app manages them, the admin of a company switches them, whoever builds asks which one works for them.
import type { Route } from '../routes.ts';
import { adminAgents, myAgents, setAgent, stepAgents, tryVersionOf } from '../appAgents/company.ts';
import { runtimeHealth } from '../appAgents/health.ts';
import { dropExample, inboxPage, layExample, receiveFile, takePack } from '../appAgents/inbox.ts';
import { agentPage, backTo, changeDraft, changeTeam, dropDraft, makeSub, makeVersion, mapPage, stopVersion, useDraft } from '../appAgents/manage.ts';
import { measurePage, startMeasure, stopMeasure } from '../appAgents/measure.ts';
import { sayMore, dropCase, keepCase, playground, startTry } from '../appAgents/playground.ts';
import { ownerRun, ownerRuns } from '../appAgents/trace.ts';
import { written } from '../appAgents/link/events.ts';
import { mustBePackage } from '../appAgents/link/marks.ts';
import { connectLab, forgetLab, readVersion, syncLab, testLab } from '../appAgents/link/sync.ts';
import { importFromLab, rolesPage } from '../appAgents/link/import.ts';

const here = { latestOnly: true } as const, all = { company: true, latestOnly: true } as const;
export const AGENT_ROUTES: Route[] = [
  { method: 'GET', path: '/api/app-agents', ...all, needs: 'engineer.read', handle: (c, r) => myAgents(c, r.user) },
  { method: 'GET', path: '/api/app-agents/steps', ...here, needs: 'engineer.read', handle: (c) => stepAgents(c) },
  { method: 'POST', path: '/api/app-agents/steps/:id', ...here, needs: 'workflow.edit', handle: (c, r) => tryVersionOf(c, r.user, r.params.id, r.body) },
  { method: 'GET', path: '/api/admin/app-agents', ...all, needs: 'ai.manage', handle: (c) => adminAgents(c) },
  { method: 'PUT', path: '/api/admin/app-agents/:id', ...all, needs: 'ai.manage', handle: (c, r) => setAgent(c, r.user, r.params.id, r.body) },
];
export const AGENT_OWNER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/owner/runtime-health', ...here, needs: 'agent.manage', handle: (c) => runtimeHealth(c) },
  { method: 'GET', path: '/api/owner/agents-runs', ...here, needs: 'agent.manage', handle: (c, r) => ownerRuns(c.db, r.query) },
  { method: 'GET', path: '/api/owner/agents-runs/:id', ...here, needs: 'agent.manage', handle: (c, r) => ownerRun(c.db, r.params.id) },
  { method: 'GET', path: '/api/owner/agents', ...here, needs: 'agent.manage', handle: (c) => mapPage(c) },
  { method: 'GET', path: '/api/owner/agents/:id', ...here, needs: 'agent.manage', handle: (c, r) => agentPage(c, r.params.id) },
  { method: 'POST', path: '/api/owner/agents/:id/versions', ...here, needs: 'agent.manage', handle: (c, r) => makeVersion(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/owner/agents-sub', ...here, needs: 'agent.manage', handle: (c, r) => makeSub(c, r.user, r.body) },
  { method: 'PUT', path: '/api/owner/agents-draft', ...here, needs: 'agent.manage', handle: (c, r) => { mustBePackage(c.db, r.body); return changeDraft(c, r.user, r.body); } },
  { method: 'PUT', path: '/api/owner/agents-team', ...here, needs: 'agent.manage', handle: (c, r) => { mustBePackage(c.db, r.body); return changeTeam(c, r.user, r.body); } },
  { method: 'POST', path: '/api/owner/agents-draft/drop', ...here, needs: 'agent.manage', handle: (c) => dropDraft(c) },
  { method: 'POST', path: '/api/owner/agents-draft/use', ...here, needs: 'agent.manage', handle: (c, r) => written(c, r.user, 'activate', null, () => useDraft(c, r.user, r.body)) },
  { method: 'POST', path: '/api/owner/agents-sets/:version/use', ...here, needs: 'agent.manage', handle: (c, r) => written(c, r.user, 'back', Number(r.params.version), () => backTo(c, r.user, r.params.version)) },
  { method: 'POST', path: '/api/owner/agents/:id/stop', ...here, needs: 'agent.manage', handle: (c, r) => stopVersion(c, r.user, r.params.id, r.body) },
  { method: 'GET', path: '/api/owner/agents-playground', ...here, needs: 'agent.manage', handle: (c, r) => playground(c, r.query) },
  { method: 'POST', path: '/api/owner/agents-playground', ...here, needs: 'agent.manage', handle: (c, r) => startTry(c, r.user, r.body) },
  { method: 'POST', path: '/api/owner/agents-playground/:id/say', ...here, needs: 'agent.manage', handle: (c, r) => sayMore(c, r.params.id, r.body) },
  { method: 'POST', path: '/api/owner/agents-playground/:id/keep', ...here, needs: 'agent.manage', handle: (c, r) => keepCase(c, r.user, r.params.id, r.body) },
  { method: 'POST', path: '/api/owner/agents-cases/:id/drop', ...here, needs: 'agent.manage', handle: (c, r) => dropCase(c, r.params.id) },
  { method: 'GET', path: '/api/owner/agents-inbox', ...here, needs: 'agent.manage', handle: (c) => inboxPage(c) },
  { method: 'POST', path: '/api/owner/agents-file', ...here, needs: 'agent.manage', handle: (c, r) => receiveFile(c, r.body) },
  { method: 'POST', path: '/api/owner/agents-example', ...here, needs: 'agent.manage', handle: (c) => layExample(c) },
  { method: 'POST', path: '/api/owner/agents-example/drop', ...here, needs: 'agent.manage', handle: (c) => dropExample(c) },
  { method: 'POST', path: '/api/owner/agents-inbox/:name', ...here, needs: 'agent.manage', handle: (c, r) => takePack(c, r.user, r.params.name, r.body) },
  // the link to an Agent Lab (appAgents/link/): reading, and import onto the shelf; nothing comes into use but by the press of the draft
  { method: 'GET', path: '/api/owner/lab-link', ...here, needs: 'agent.manage', handle: (c) => rolesPage(c) },
  { method: 'PUT', path: '/api/owner/lab-link', ...here, needs: 'agent.manage', handle: async (c, r) => { const tried = await connectLab(c, r.user, r.body); return { ...rolesPage(c), tried }; } },
  { method: 'POST', path: '/api/owner/lab-link/test', ...here, needs: 'agent.manage', handle: (c, r) => testLab(c, r.body) },
  { method: 'POST', path: '/api/owner/lab-link/sync', ...here, needs: 'agent.manage', handle: async (c, r) => { await syncLab(c, r.user); return rolesPage(c); } },
  { method: 'POST', path: '/api/owner/lab-link/forget', ...here, needs: 'agent.manage', handle: (c, r) => { forgetLab(c, r.user); return rolesPage(c); } },
  { method: 'POST', path: '/api/owner/lab-link/import', ...here, needs: 'agent.manage', handle: (c, r) => importFromLab(c, r.user, r.body) },
  { method: 'GET', path: '/api/owner/lab-link/version', ...here, needs: 'agent.manage', handle: (c, r) => readVersion(c, r.query.get('kind') ?? '', r.query.get('id') ?? '', r.query.get('version') ?? '', {}, r.query.get('package')) },
  { method: 'GET', path: '/api/owner/agents-measure', ...here, needs: 'agent.manage', handle: (c, r) => measurePage(c, r.query) },
  { method: 'POST', path: '/api/owner/agents-measure', ...here, needs: 'agent.manage', handle: (c, r) => startMeasure(c, r.user, r.body) },
  { method: 'POST', path: '/api/owner/agents-measure/:id/stop', ...here, needs: 'agent.manage', handle: (c, r) => stopMeasure(c, r.params.id) },
];
