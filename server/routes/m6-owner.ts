// The addresses M6 brings, all of the owner of the app. inShoes: also open while they stand in the shoes of somebody of the test room (app.ts); everything else of the owner is closed there, as it is to that person.
import { backupsPage, makeBackup, rehearse, restore } from '../owner/backup.ts';
import { addCompany, companiesPage, setCompany } from '../owner/companies.ts';
import { deleteCompany, sendExport, whatGoes } from '../owner/companyDelete.ts';
import type { Route } from '../routes.ts';

export const M6_OWNER_ROUTES: Route[] = [
  { method: 'GET', path: '/api/owner/companies', latestOnly: true, needs: 'owner.read', handle: (c) => companiesPage(c) },
  { method: 'POST', path: '/api/owner/companies', latestOnly: true, needs: 'owner.read', handle: (c, r) => addCompany(c, r.user, r.body) },
  { method: 'POST', path: '/api/owner/companies/:id', latestOnly: true, needs: 'owner.read', handle: (c, r) => setCompany(c, r.user, r.params.id, r.body) },
  { method: 'GET', path: '/api/owner/companies/:id/goes', latestOnly: true, needs: 'owner.read', handle: (c, r) => whatGoes(c, r.params.id) },
  { method: 'POST', path: '/api/owner/companies/:id/delete', latestOnly: true, needs: 'owner.read', handle: async (c, r) => ({ ...await deleteCompany(c, r.user, r.params.id, r.body), page: companiesPage(c) }) },
  { method: 'GET', path: '/api/owner/exports/:id', latestOnly: true, needs: 'owner.read', handle: () => null, raw: (c, p, res, headers) => sendExport(c, p.id, res, headers) },
  { method: 'GET', path: '/api/owner/backups', latestOnly: true, needs: 'owner.read', handle: (c) => backupsPage(c) },
  { method: 'POST', path: '/api/owner/backups', latestOnly: true, needs: 'owner.read', handle: async (c, r) => { await makeBackup(c, r.user); return backupsPage(c); } },
  { method: 'POST', path: '/api/owner/backups/:id/rehearse', latestOnly: true, needs: 'owner.read', handle: async (c, r) => { await rehearse(c, r.user, r.params.id); return backupsPage(c); } },
  { method: 'POST', path: '/api/owner/backups/:id/restore', latestOnly: true, needs: 'owner.read', handle: async (c, r) => { const { safe } = await restore(c, r.user, r.params.id, r.body.name); return { ...backupsPage(c), safe }; } },
];
