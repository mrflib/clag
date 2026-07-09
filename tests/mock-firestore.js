// In-memory mock of the four Firestore REST endpoints the app uses.
// Tests point the page's fetch at this instead of the live database.
const http = require('http');

function start(port) {
  const store = new Map(); // document path -> json string

  const srv = http.createServer((req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }

    const u = new URL(req.url, 'http://x');
    const m = u.pathname.match(/^\/v1\/projects\/[^/]+\/databases\/\([^)]*\)\/documents\/(.+)$/);
    if (!m) { res.writeHead(404); res.end('{}'); return; }
    const path = decodeURIComponent(m[1]);

    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      const segs = path.split('/');
      if (req.method === 'GET') {
        if (segs.length % 2 === 1) {
          // collection -> list direct children
          const prefix = path + '/';
          const documents = [...store.entries()]
            .filter(([k]) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'))
            .map(([k, v]) => ({
              name: 'projects/mock/databases/(default)/documents/' + k,
              fields: { json: { stringValue: v } }
            }));
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(documents.length ? { documents } : {}));
        } else if (store.has(path)) {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({
            name: 'projects/mock/databases/(default)/documents/' + path,
            fields: { json: { stringValue: store.get(path) } }
          }));
        } else {
          res.writeHead(404); res.end('{}');
        }
      } else if (req.method === 'PATCH') {
        try {
          store.set(path, JSON.parse(body).fields.json.stringValue);
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end('{}');
        } catch (e) { res.writeHead(400); res.end('{}'); }
      } else if (req.method === 'DELETE') {
        store.delete(path);
        res.writeHead(200); res.end('{}');
      } else {
        res.writeHead(405); res.end();
      }
    });
  });

  return new Promise(resolve => srv.listen(port, () => resolve({ server: srv, store })));
}

// inject into a puppeteer page BEFORE goto: reroutes firestore fetches to the mock
async function reroute(page, port) {
  await page.evaluateOnNewDocument((p) => {
    const orig = window.fetch.bind(window);
    window.fetch = (url, opts) => {
      if (typeof url === 'string' && url.indexOf('https://firestore.googleapis.com/') === 0)
        url = 'http://localhost:' + p + '/' + url.slice('https://firestore.googleapis.com/'.length);
      return orig(url, opts);
    };
  }, port);
}

module.exports = { start, reroute };
