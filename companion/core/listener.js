// Local HTTP listener on 127.0.0.1. Accepts only {tool, event, session_id, ts} from ntt-notify (Bearer token from
// ~/.ntt/companion.json, mode 0600). Any other field in the body is dropped before anything else sees it.
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');

const MAX_BODY = 2048;
const TOOL_RE = /^[a-z0-9][a-z0-9-]{0,31}$/, EVENTS = ['start', 'stop', 'wait'];

function ensureToken(home) {
  const file = path.join(home, 'companion.json');
  let cfg = {}; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { }
  if (!/^[A-Za-z0-9_-]{32,}$/.test(cfg.token || '')) cfg.token = crypto.randomBytes(24).toString('base64url');
  return { file, cfg };
}
function writeInfo(file, info) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.' + process.pid; fs.writeFileSync(tmp, JSON.stringify(info, null, 2) + '\n', { mode: 0o600 }); fs.renameSync(tmp, file);
  try { fs.chmodSync(file, 0o600); } catch (e) { }
}

// handlers: onEvent({tool,event,session}), onOpen({src}), getState() ; log(line)
function startListener({ home, app: appPath, port = 39591, tries = 10, handlers, log = () => { } }) {
  const { file, cfg } = ensureToken(home);
  const token = cfg.token;
  const tokBuf = Buffer.from('Bearer ' + token);
  const authed = req => { const a = Buffer.from(String(req.headers.authorization || '')); return a.length === tokBuf.length && crypto.timingSafeEqual(a, tokBuf); };
  const server = http.createServer((req, res) => {
    const send = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(obj ? JSON.stringify(obj) : ''); };
    // only local clients, no browsers (DNS rebinding / CSRF): Host must be loopback, no Origin header
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(host) || req.headers.origin) return send(403);
    if (!authed(req)) return send(401);
    const url = req.url.split('?')[0];
    if (req.method === 'GET' && url === '/v1/ping') return send(200, { ok: true, app: 'ninetothief-companion' });
    if (req.method === 'GET' && url === '/v1/state') return send(200, handlers.getState ? handlers.getState() : {});
    if (req.method !== 'POST') return send(405);
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > MAX_BODY) { req.destroy(); return; } chunks.push(c); });
    req.on('end', () => {
      let m; try { m = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return send(400); }
      if (url === '/v1/event') {
        const tool = String(m.tool || '').toLowerCase(), event = String(m.event || '').toLowerCase();
        if (!TOOL_RE.test(tool) || !EVENTS.includes(event)) return send(400);
        const session = m.session_id == null ? null : String(m.session_id).replace(/[^\w.:-]/g, '').slice(0, 64) || null;
        const ev = { tool, event, session };          // whitelist: nothing else from the body survives
        log(JSON.stringify(Object.assign({ at: new Date().toISOString() }, ev)));
        send(204);
        try { handlers.onEvent(ev); } catch (e) { log('handler error ' + e.message); }
        return;
      }
      if (url === '/v1/open') { send(204); try { handlers.onOpen && handlers.onOpen({ src: String(m.src || 'manual').replace(/[^a-z0-9-]/gi, '').slice(0, 24) }); } catch (e) { } return; }
      send(404);
    });
  });
  return new Promise((resolve, reject) => {
    let p = port, left = tries;
    server.on('error', e => { if (e.code === 'EADDRINUSE' && --left > 0) { p++; server.listen(p, '127.0.0.1'); } else reject(e); });
    server.on('listening', () => {
      writeInfo(file, Object.assign({ port: p, token, pid: process.pid }, appPath ? { app: appPath } : {}));
      resolve({ server, port: p, token, file, close: () => new Promise(r => server.close(r)) });
    });
    server.listen(p, '127.0.0.1');
  });
}
module.exports = { startListener };
