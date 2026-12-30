const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.K_SERVICE ? '0.0.0.0' : '127.0.0.1';

const ALLOWED_FILES = new Set(['index.html', 'styles.css', 'app.js', 'words.js']);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0];
  const requested = urlPath === '/' ? 'index.html' : path.basename(urlPath);
  const fileName = ALLOWED_FILES.has(requested) ? requested : 'index.html';
  const filePath = path.join(__dirname, fileName);
  const ext = path.extname(fileName).toLowerCase();

  fs.readFile(filePath, (readErr, data) => {
    if (readErr) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
      return;
    }

    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(data);
  });
});

server.listen(PORT, HOST, () => {
  console.log(`YDS Doomscroll çalışıyor: http://localhost:${PORT}`);
});
