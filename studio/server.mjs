// Studio preview (Track B): a static server, nothing else. No API, no data on the server: the preview keeps its state in the browser.
// Start: STUDIO_REVIEW_DIR=<folder of the review pack> node studio/server.mjs   (127.0.0.1:9050, or STUDIO_PORT)
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.STUDIO_PORT ?? 9050);
const REVIEW = process.env.STUDIO_REVIEW_DIR ? path.resolve(process.env.STUDIO_REVIEW_DIR) : null;
// the review pack of the checkpoint-1 refinement: STUDIO_REVIEW_1R_DIR, or the folder cp1r beside the first pack
const REVIEW_2 = process.env.STUDIO_REVIEW_2_DIR ? path.resolve(process.env.STUDIO_REVIEW_2_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp2') : null;
const REVIEW_3 = process.env.STUDIO_REVIEW_3_DIR ? path.resolve(process.env.STUDIO_REVIEW_3_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp3') : null;
const REVIEW_35 = process.env.STUDIO_REVIEW_35_DIR ? path.resolve(process.env.STUDIO_REVIEW_35_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp3.5') : null;
const REVIEW_4 = process.env.STUDIO_REVIEW_4_DIR ? path.resolve(process.env.STUDIO_REVIEW_4_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp4') : null;
const REVIEW_5 = process.env.STUDIO_REVIEW_5_DIR ? path.resolve(process.env.STUDIO_REVIEW_5_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp5') : null;
const REVIEW_1R = process.env.STUDIO_REVIEW_1R_DIR ? path.resolve(process.env.STUDIO_REVIEW_1R_DIR) : REVIEW ? path.join(path.dirname(REVIEW), 'cp1r') : null;

// The only folders a request may read. Anything else, or anything that climbs out with '..', is 404.
const ALLOWED = ['', 'ui', 'fixtures', 'projects', 'start', 'overview', 'settings', 'soon', 'playground', 'workflow', 'testing', 'brain', 'skills', 'runs', 'appws', 'context', 'live'];

const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.md': 'text/plain; charset=utf-8', '.json': 'application/json; charset=utf-8', '.ico': 'image/x-icon',
};

// The browser itself refuses any call that leaves this origin.
const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; connect-src 'self'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

function send(res, status, body, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, { ...HEADERS, 'Content-Type': type });
  res.end(body);
}

function inside(root, rel) {
  const full = path.resolve(root, rel);
  return full === root || full.startsWith(root + path.sep) ? full : null;
}

function serveFile(res, full) {
  fs.stat(full, (err, st) => {
    if (err || !st.isFile()) return send(res, 404, 'Not found');
    res.writeHead(200, { ...HEADERS, 'Content-Type': TYPES[path.extname(full).toLowerCase()] ?? 'application/octet-stream' });
    fs.createReadStream(full).pipe(res);
  });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Only GET');
  let url;
  try { url = new URL(req.url, 'http://127.0.0.1'); } catch { return send(res, 400, 'Bad address'); }
  const p = decodeURIComponent(url.pathname);

  // /review/1r/ → review.html of the refinement pack, /review/1r/<file> → its files (/review/1r is sent on to /review/1r/)
  if (p === '/review/1r') { res.writeHead(302, { ...HEADERS, Location: '/review/1r/' }); return res.end(); }
  if (p.startsWith('/review/1r/')) {
    if (!REVIEW_1R) return send(res, 404, 'No refinement pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_1R_DIR');
    const rest = p.slice('/review/1r/'.length);
    const full = inside(REVIEW_1R, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review/3.5/ → review.html of the external test's pack: STUDIO_REVIEW_35_DIR, or the folder cp3.5 beside the first pack
  if (p === '/review/3.5') { res.writeHead(302, { ...HEADERS, Location: '/review/3.5/' }); return res.end(); }
  if (p.startsWith('/review/3.5/')) {
    if (!REVIEW_35) return send(res, 404, 'No external test pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_35_DIR');
    const rest = p.slice('/review/3.5/'.length);
    const full = inside(REVIEW_35, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review/5/ → review.html of checkpoint 5's pack: STUDIO_REVIEW_5_DIR, or the folder cp5 beside the first pack
  if (p === '/review/5') { res.writeHead(302, { ...HEADERS, Location: '/review/5/' }); return res.end(); }
  if (p.startsWith('/review/5/')) {
    if (!REVIEW_5) return send(res, 404, 'No checkpoint 5 pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_5_DIR');
    const rest = p.slice('/review/5/'.length);
    const full = inside(REVIEW_5, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review/4/ → review.html of checkpoint 4's pack: STUDIO_REVIEW_4_DIR, or the folder cp4 beside the first pack
  if (p === '/review/4') { res.writeHead(302, { ...HEADERS, Location: '/review/4/' }); return res.end(); }
  if (p.startsWith('/review/4/')) {
    if (!REVIEW_4) return send(res, 404, 'No checkpoint 4 pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_4_DIR');
    const rest = p.slice('/review/4/'.length);
    const full = inside(REVIEW_4, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review/3/ → review.html of checkpoint 3's pack: STUDIO_REVIEW_3_DIR, or the folder cp3 beside the first pack
  if (p === '/review/3') { res.writeHead(302, { ...HEADERS, Location: '/review/3/' }); return res.end(); }
  if (p.startsWith('/review/3/')) {
    if (!REVIEW_3) return send(res, 404, 'No checkpoint 3 pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_3_DIR');
    const rest = p.slice('/review/3/'.length);
    const full = inside(REVIEW_3, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review/2/ → review.html of checkpoint 2's pack: STUDIO_REVIEW_2_DIR, or the folder cp2 beside the first pack
  if (p === '/review/2') { res.writeHead(302, { ...HEADERS, Location: '/review/2/' }); return res.end(); }
  if (p.startsWith('/review/2/')) {
    if (!REVIEW_2) return send(res, 404, 'No checkpoint 2 pack: start the server with STUDIO_REVIEW_DIR or STUDIO_REVIEW_2_DIR');
    const rest = p.slice('/review/2/'.length);
    const full = inside(REVIEW_2, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }
  // /review, /review/1 → review.html of the pack; /review/<file> or /review/1/<file> → that file of the pack
  if (p === '/review' || p.startsWith('/review/')) {
    if (!REVIEW) return send(res, 404, 'No review pack: start the server with STUDIO_REVIEW_DIR');
    const rest = p.replace(/^\/review\/?/, '').replace(/^1\/?/, '');
    const full = inside(REVIEW, rest === '' ? 'review.html' : rest);
    return full ? serveFile(res, full) : send(res, 404, 'Not found');
  }

  if (p === '/' || p === '/index.html') return serveFile(res, path.join(HERE, 'index.html'));
  const rel = p.replace(/^\/+/, '');
  const dir = path.dirname(rel) === '.' ? '' : path.dirname(rel).split('/')[0];
  if (!ALLOWED.includes(dir) || rel.endsWith('.mjs') || rel.split('/').some((s) => s.startsWith('.'))) return send(res, 404, 'Not found');
  const full = inside(HERE, rel);
  return full ? serveFile(res, full) : send(res, 404, 'Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Studio preview: http://127.0.0.1:${PORT}/  (review pack: ${REVIEW ?? 'none'}; refinement pack: ${REVIEW_1R ?? 'none'}; checkpoint 2 pack: ${REVIEW_2 ?? 'none'})`);
});
