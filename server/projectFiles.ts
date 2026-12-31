// Pictures and videos a map box shows, sent from the project's own "media" folder.
// Address: /api/files/<project>/<path inside media>. Two checks on every file:
//   the person is in the project (a project they are not in answers "not found", like every other request), and it is not paused, unless they are its admin
//   the path stays inside media/ after "..", odd characters and links are resolved; anything else is "not found"
import fs from 'node:fs';
import type http from 'node:http';
import path from 'node:path';
import { isPaused, PAUSED, pickProject } from './access.ts';
import type { User } from './auth.ts';
import type { AppContext } from './context.ts';
import { decoded, Refusal } from './util.ts';

const TYPES: Record<string, string> = { '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.png': 'image/png', '.webp': 'image/webp', '.mp4': 'video/mp4' };

/** the file on disk for a path asked for, or a refusal; never a file outside the project's media folder */
export function mediaFile(context: AppContext, user: User, projectId: string, asked: string): string {
  const project = pickProject(context.db, user, context.projects(), projectId);
  if (project.role !== 'admin' && isPaused(context.db, project.id)) throw new Refusal(PAUSED, 409);
  const root = project.mediaDir;
  const notFound = new Refusal('ไม่พบไฟล์นี้', 404);
  if (!fs.existsSync(root) || asked.includes('\0')) throw notFound;
  const file = path.resolve(root, asked);
  if (!file.startsWith(root + path.sep) || !TYPES[path.extname(file).toLowerCase()]) throw notFound;
  if (!fs.existsSync(file)) throw notFound;
  // a link inside media/ that points elsewhere is refused too
  const real = fs.realpathSync(file);
  if (!real.startsWith(fs.realpathSync(root) + path.sep) || !fs.statSync(real).isFile()) throw notFound;
  return real;
}

/** sends the file; a video may be asked for in parts (Range), which is how browsers play and seek it */
export function sendMediaFile(context: AppContext, user: User, pathname: string, req: http.IncomingMessage, res: http.ServerResponse, headers: Record<string, string>): void {
  const [projectId, ...rest] = pathname.slice('/api/files/'.length).split('/').map(decoded);
  const file = mediaFile(context, user, projectId ?? '', rest.join('/'));
  const size = fs.statSync(file).size;
  const type = TYPES[path.extname(file).toLowerCase()];
  const range = String(req.headers.range ?? '').match(/^bytes=(\d+)-(\d*)$/);
  // never kept by the browser: it would hand the picture to whoever signs in next, without asking (as sendJson in app.ts)
  const common = { 'Content-Type': type, 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes', ...headers };
  if (range) {
    const start = Number(range[1]);
    const end = Math.min(range[2] ? Number(range[2]) : size - 1, size - 1);
    if (start > end) throw new Refusal('ช่วงไฟล์ไม่ถูก', 416);
    res.writeHead(206, { ...common, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, { ...common, 'Content-Length': String(size) });
  fs.createReadStream(file).pipe(res);
}
