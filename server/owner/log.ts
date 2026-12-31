// บันทึก for the owner of the app: what they did themself, when the app was started and what broke, newest first. It says which company, never which project, person or word.
import type { Db } from '../db.ts';
import { appVersion } from '../appFacts.ts';
import { nowIso } from '../util.ts';

/** written once with every start (app.ts) */
export function noteStart(db: Db): void { const [version, code] = appVersion().split(' '); db.prepare('INSERT INTO app_starts (at, version, code) VALUES (?, ?, ?)').run(nowIso(), version, code?.replace(/[()]/g, '') ?? null); }
