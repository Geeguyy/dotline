// The menu of a project, the same whatever it builds, and the landing of Build App. Nothing here builds or runs.

// soon: an area that is planned. It is shown with “Coming Soon” and opens nothing.
const item = (id) => ({ id, soon: id === 'releases' });
export const MENU = [
  { id: 'top', items: ['overview', 'workflow', 'playground'].map(item) },
  { id: 'knowledge', items: ['brain', 'skills'].map(item) },
  { id: 'testing', items: ['testing', 'runs'].map(item) },
  { id: 'delivery', items: ['releases', 'settings'].map(item) },
];

// What the app would stand on and what it lacks: facts of the project, each with where it stands. chosen: a saved version's id.
export function landing(d, p, { counts = {} } = {}) {
  const versions = [...(p.versions ?? [])].sort((a, b) => (a.savedAt < b.savedAt ? 1 : -1)).map((v) => ({ id: v.id, savedAt: v.savedAt, savedBy: v.savedBy, note: v.note, live: p.deployment?.version === v.id }));
  const chosen = versions.find((v) => v.id === p.app?.version) ?? null;
  const lacks = [
    ...(chosen ? [] : [{ id: 'version', state: versions.length ? 'choose' : 'none', at: versions.length ? null : 'workflow' }]),
    { id: 'screens', state: 'later' },
    { id: 'tools', state: 'later' },
    { id: 'runtime', state: 'later' },
    { id: 'tests', state: 'later' },
  ];
  return { versions, chosen, gone: !!p.app?.version && !chosen, lacks, shared: ['brain', 'skills', 'runs'].map((id) => ({ id, count: counts[id] ?? null })) };
}
export function chooseVersion(p, id) {
  if (id != null && !p.versions?.some((v) => v.id === id)) return { error: 'aw.no.version' };
  return { ...p, app: { ...(p.app ?? {}), version: id } };
}
