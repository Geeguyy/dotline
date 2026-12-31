// A test-only state: the demo data as commit ccb9972 had it, every project as Build App. It holds the Protected span checker
// and its way through Tool Builder, which no project of the demo has any more; unit tests and presses read it, no page does.
import fs from 'node:fs';
import { completeBrain } from '../brain/upgrade.js';

export function appState(now = Date.now()) {
  const raw = JSON.parse(fs.readFileSync(new URL('./app.json', import.meta.url), 'utf8'));
  const by = now - Date.parse(raw.seededAt);
  const shift = (v) => (typeof v === 'string' ? (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v) ? new Date(Date.parse(v) + by).toISOString() : v) : Array.isArray(v) ? v.map(shift) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shift(x)])) : v);
  const d = shift(raw);
  completeBrain(d); // as on load: that commit knew no approval of a single version
  return d;
}
