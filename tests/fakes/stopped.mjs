// An app that is stopped dead in the middle of a permanent delete (tests/studioDelete.test.ts): node stopped.mjs <setup.json> <where>. where: 'aside' as soon as the folder is moved, 'rows' as soon as the rows are gone.
import fs from 'node:fs';
import { startApp } from '../../server/app.ts';
import { deleteForever, deleteLook } from '../../server/projectDelete.ts';
const { config, project, user } = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')), where = process.argv[3], dead = () => process.kill(process.pid, 'SIGKILL');
const { context } = await startApp(config), scoped = { ...context, project: context.projects().find((p) => p.id === project) };
const move = fs.renameSync; if (where === 'aside') fs.renameSync = (a, b) => { move(a, b); if (String(b).includes('.gone-')) dead(); };
const rm = fs.rmSync; if (where === 'rows') fs.rmSync = (at, o) => { if (String(at).includes('.gone-')) dead(); rm(at, o); };
const seen = deleteLook(scoped, user); await deleteForever(scoped, user, { name: seen.name, print: seen.print });
console.log('it went on to the end'); process.exit(3);
