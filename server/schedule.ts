// Work that begins by the clock (เริ่มงานเมื่อ → ตามเวลา): the same job every time, in the name of the owner of the workflow and on the quota of the project. Looked at once a minute.
// Closed at the time: it runs once when the app opens again, and says that it is late; the times before that one are written down as missed, not run one after another.
import { getLive } from './versions.ts';

const ZONE = 7 * 3_600_000, DAY = 86_400_000;
/** the next time after a moment, in the time of Thailand. days: 0 = Sunday */
export function nextAt(days: number[], at: string, after: number): number {
  const [h, m] = at.split(':').map(Number), local = new Date(after + ZONE), midnight = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  for (let d = 0; d <= 7; d++) { const day = midnight + d * DAY, due = day + (h * 60 + m) * 60_000 - ZONE; if (due > after && days.includes(new Date(day).getUTCDay())) return due; }
  throw new Error('no day is chosen');
}
