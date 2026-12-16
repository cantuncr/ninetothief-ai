#!/usr/bin/env node
// ntt-notify — tells the Nine to Thief companion app that an AI tool started, stopped, or is waiting for you.
//
//   usage: ntt-notify <tool> <start|stop|wait> [--session <id>] [--print empty|continue] [--fallback-npx]
//
// AUDIT NOTES (this file is meant to be read in two minutes):
//   * AI tools run this from their hooks and pipe a JSON payload into stdin. That payload contains your prompt and the
//     model's answer. We DISCARD stdin: the bytes are read into a no-op handler and dropped. They are never parsed,
//     stored, logged or sent anywhere. (Reading is needed only so the tool's write into the pipe does not fail.)
//   * The ONLY thing sent is {tool, event, session_id?, ts}. session_id is sent only if you pass --session or set the
//     NTT_SESSION env var. The destination is 127.0.0.1 (the companion app). Nothing else, no analytics.
//   * Optional fallback when the companion is not running (only if `ninetothief setup` wrote ~/.ntt/fallback.json, or
//     --fallback-npx is passed): start the ninetothief CLI detached, which opens a small browser window. See part 4.
//   * It always exits 0 and quickly (hard limit below), so it can never block or fail your agent.
//   * No dependencies. Node 14+.
'use strict';
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path');

const HARD_LIMIT_MS = 900;      // absolute upper bound on our runtime
const LOCAL_TIMEOUT_MS = 300;   // the companion answers in ~1 ms; give up quickly if it is not running
const done = () => process.exit(0);
setTimeout(done, HARD_LIMIT_MS);

// 1) stdin: read and throw away. Never parsed, never kept.
let stdinOpen = !process.stdin.isTTY;
if (stdinOpen) {
  process.stdin.on('data', () => { /* discarded on purpose */ });
  process.stdin.on('end', () => { stdinOpen = false; });
  process.stdin.on('error', () => { stdinOpen = false; });
  process.stdin.resume();
}

// 2) arguments
const argv = process.argv.slice(2), pos = [];
let session = process.env.NTT_SESSION || '', print = '', npx = false;
for (let i = 0; i < argv.length; i++) {
  if (argv[i] === '--session') session = argv[++i] || '';
  else if (argv[i] === '--print') print = argv[++i] || '';
  else if (argv[i] === '--fallback-npx') npx = true;
  else pos.push(argv[i]);
}
const tool = String(pos[0] || '').toLowerCase(), event = String(pos[1] || '').toLowerCase();
// Some tools want a JSON answer on stdout. --print picks one of these fixed answers (never anything derived from input):
const ANSWERS = { empty: '{}', continue: '{"continue":true}' }; // Gemini/Antigravity: {} ; Cursor beforeSubmitPrompt: continue
if (ANSWERS[print]) process.stdout.write(ANSWERS[print] + '\n');
if (!/^[a-z0-9][a-z0-9-]{0,31}$/.test(tool) || !['start', 'stop', 'wait'].includes(event)) finish();
else send();

// 3) where the companion listens: ~/.ntt/companion.json = {port, token}, written by the app (mode 0600)
function readJson(file) { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; } }
function home() { return process.env.NTT_HOME || path.join(os.homedir(), '.ntt'); }

function send() {
  const cfg = readJson(path.join(home(), 'companion.json')) || {};
  const port = Number(process.env.NTT_PORT || cfg.port || 39591);
  const body = JSON.stringify({ tool, event, session_id: session ? String(session).slice(0, 64) : undefined, ts: Date.now() });
  const req = http.request({ host: '127.0.0.1', port, path: '/v1/event', method: 'POST', timeout: LOCAL_TIMEOUT_MS,
    headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), authorization: 'Bearer ' + (cfg.token || '') } },
  res => { res.resume(); res.on('end', finish); });
  req.on('timeout', () => req.destroy(new Error('timeout')));
  req.on('error', fallback); // companion not running: optional fallback, else silent no-op
  req.end(body);
}

// 4) companion not running: hand over to the ninetothief CLI (it opens a small browser window after its own delay and
//    shows "done" through the game server). Only if set up: ~/.ntt/fallback.json = {"argv": [...]} written by
//    `ninetothief setup`, or --fallback-npx (used by the Claude Code plugin). The CLI is started detached, with no
//    stdin, so it never sees the hook payload either. Without either: silent no-op.
function fallback() {
  // the companion app is installed but not running: start it in the background with this event (start only)
  const info = readJson(path.join(home(), 'companion.json'));
  if (event === 'start' && info && typeof info.app === 'string' && fs.existsSync(info.app)) {
    try {
      const [cmd, args] = process.platform === 'darwin' ? ['open', ['-g', '-a', info.app, '--args', '--ntt-event', tool, event]] : [info.app, ['--ntt-event', tool, event]];
      const env = Object.assign({}, process.env); delete env.ELECTRON_RUN_AS_NODE; // set by our launcher; the app must start as an app
      require('child_process').spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true, env }).unref();
      return finish();
    } catch (e) { /* fall through to the CLI */ }
  }
  const fb = readJson(path.join(home(), 'fallback.json'));
  const argv = fb && Array.isArray(fb.argv) && fb.argv.length ? fb.argv.map(String) : npx ? ['npx', '-y', 'ninetothief'] : null;
  const sub = { start: 'prompt', stop: 'stop' }[event];
  if (!argv || !sub) return finish();
  try {
    // hooks often run with a bare PATH (GUI apps): put our own node first so `npx` (#!/usr/bin/env node) can start
    const env = Object.assign({}, process.env, { PATH: path.dirname(process.execPath) + path.delimiter + (process.env.PATH || '') });
    require('child_process').spawn(argv[0], argv.slice(1).concat(['hook', sub, '--src', tool]),
      { stdio: 'ignore', detached: true, windowsHide: true, env, shell: process.platform === 'win32' }).unref();
  } catch (e) { /* ignore */ }
  finish();
}

// 5) exit once the event is sent; give a still-open stdin a moment to drain so the writer never sees a broken pipe
function finish() {
  if (!stdinOpen) return done();
  process.stdin.on('end', done);
  setTimeout(done, 150);
}
