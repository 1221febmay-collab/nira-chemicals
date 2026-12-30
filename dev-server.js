// Nira Chemicals V10: local-only live preview (no packages, no external access).
const fs = require('fs');
const http = require('http');
const path = require('path');
const INDEX = path.join(__dirname, 'index.html'), PORT = 4177;
const version = () => String(fs.statSync(INDEX).mtimeMs);
const reload = () => `<script data-nira-live-preview>
(() => {
  const initial = ${JSON.stringify(version())};
  let pending = false;
  setInterval(async () => {
    if (pending) return;
    try {
      const res = await fetch('/__version', {cache: 'no-store'});
      if (!res.ok) return;
      const current = (await res.json()).version;
      if (current !== initial) { pending = true; location.reload(); }
    } catch (_) { /* temporarily offline: retry */ }
  }, 2000);
})();
</script>`;
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

http.createServer((req,res) => {
  const parsedUrl = new URL(req.url, 'http://127.0.0.1:' + PORT);
  const pathname = decodeURIComponent(parsedUrl.pathname);

  if (pathname === '/__version') {
    res.writeHead(200, {'Content-Type':'application/json', 'Cache-Control':'no-store'});
    res.end(JSON.stringify({version: version()})); return;
  }
  if (pathname === '/' || pathname === '/index.html') {
    const html = fs.readFileSync(INDEX,'utf8');
    res.writeHead(200, {'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'});
    res.end(html.replace('</body>', reload() + '</body>')); return;
  }

  // Safe static file serving within repo directory
  const safePath = path.normalize(path.join(__dirname, pathname));
  const rel = path.relative(__dirname, safePath);
  const isSafe = rel && !rel.startsWith('..') && !path.isAbsolute(rel);

  if (isSafe && fs.existsSync(safePath)) {
    try {
      const stat = fs.statSync(safePath);
      if (stat.isFile()) {
        const ext = path.extname(safePath).toLowerCase();
        const contentType = MIME_TYPES[ext] || 'application/octet-stream';
        res.writeHead(200, {
          'Content-Type': contentType,
          'Content-Length': stat.size,
          'Cache-Control': 'no-store'
        });
        fs.createReadStream(safePath).pipe(res);
        return;
      }
    } catch (_) {
      res.writeHead(500, {'Content-Type':'text/plain'});
      res.end('Server error');
      return;
    }
  }

  res.writeHead(404,{'Content-Type':'text/plain'});res.end('Not found');
}).listen(PORT,'127.0.0.1',() => console.log('Nira Chemicals preview: http://127.0.0.1:'+PORT));
