// Who may call each address of the server, kept by hand beside the code (tests/fixtures/route-roles.json): a new address, or another right on an old one, is a change somebody makes there on purpose.
// u user · b builder · w the builder who owns the project (the workflow owner) · a admin · o owner · k a company's key (MCP) · * anyone, before signing in
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { ROOT } from '../server/config.ts';
import { BUILDER_LATEST, can, OWNS, type Role } from '../server/permissions.ts';
import { OWNER_ROUTES, ROUTES } from '../server/routes.ts';

test('no address of the server is left out of the list, and each has the roles that stand there', () => {
  const listed: string[] = JSON.parse(fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', 'route-roles.json'), 'utf8')), roles: Role[] = ['user', 'builder', 'admin', 'owner'];
  for (const route of [...ROUTES, ...OWNER_ROUTES]) assert.ok(listed.includes(`${route.method} ${route.path} ${roles.filter((x) => can(x, route.needs) || (x === 'builder' && BUILDER_LATEST.includes(route.needs))).map((x) => x[0]).join('')}${OWNS.includes(route.needs) ? 'w' : ''}`), `${route.method} ${route.path}: bring tests/fixtures/route-roles.json up to date`);
});
