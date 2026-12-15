// End-to-end: real game server (node server.js) + the Electron companion in test mode + the real ntt-notify.
// Run under the machine's browser lock:  sh .../pw/lock.sh node test/e2e.mjs
// Uses a fake HOME; ports 9721 (game) and 9722 (companion). Kills only the processes it started.
import { spawn } from 'node:child_process';
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const DIR = path.dirname(fileURLToPath(import.meta.url)), APP = path.join(DIR, '..'), REPO = path.join(APP, '..');
const ROOT = process.env.NTT_TEST_ROOT || '/private/tmp/claude-501/s/606934281439/scratchpad/comp_home';
const HOME = path.join(ROOT, 'e2e-' + process.pid); fs.rmSync(HOME, { recursive: true, force: true }); fs.mkdirSync(HOME, { recursive: true });
const NTT = path.join(HOME, '.ntt'), TLOG = path.join(HOME, 'test-report.jsonl');
const GAME_PORT = 9721, APP_PORT = 9722;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const procs = [];
let failed = 0;
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) failed++; };
const events = () => fs.existsSync(TLOG) ? fs.readFileSync(TLOG, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : [];
async function until(f, ms, what) { const t0 = Date.now(); while (Date.now() - t0 < ms) { const v = f(); if (v) return v; await sleep(150); } console.log('  (timed out waiting for ' + what + ')'); return null; }
function notify(tool, ev) { // exactly what a hook does: pipe the (secret) payload into ntt-notify
  return new Promise(res => {
    const p = spawn(process.execPath, [path.join(APP, 'notify', 'ntt-notify.js'), tool, ev], { env: { PATH: process.env.PATH, HOME, NTT_HOME: NTT }, stdio: ['pipe', 'ignore', 'ignore'] });
    p.stdin.on('error', () => { }); p.stdin.end(JSON.stringify({ prompt: 'SECRET_PROMPT do the thing', last_assistant_message: 'SECRET_PROMPT done' }));
    p.on('exit', res);
  });
}
function cleanup() { for (const p of procs) { try { process.kill(p.pid, 'SIGTERM'); } catch (e) { } } }
process.on('exit', cleanup); process.on('SIGINT', () => { cleanup(); process.exit(1); });

try {
  // 1) the real game
  const srv = spawn(process.execPath, ['server.js'], { cwd: REPO, env: Object.assign({}, process.env, { PORT: String(GAME_PORT), HOST: '127.0.0.1' }), stdio: 'ignore' });
  procs.push(srv);
  ok(await until(() => fetch(`http://127.0.0.1:${GAME_PORT}/healthz`).then(r => r.ok).catch(() => false) && true, 8000, 'game server'), `game server pid ${srv.pid} on ${GAME_PORT}`);
  await sleep(300);

  // 2) the companion, test mode (hidden window, reports to TLOG)
  const electron = require(path.join(APP, 'node_modules', 'electron'));
  const app = spawn(electron, [APP], { env: { PATH: process.env.PATH, HOME, NTT_HOME: NTT, NTT_TEST: '1', NTT_TEST_LOG: TLOG, NTT_PORT: String(APP_PORT), NTT_GAME_URL: `http://127.0.0.1:${GAME_PORT}`, NTT_DEBOUNCE_SEC: '2', NTT_ELECTRON_DATA: path.join(HOME, 'electron-data'), NTT_OPEN_SETTINGS: '1', NTT_TEST_SHOT: path.join(HOME, 'shot.png') }, stdio: ['ignore', 'pipe', 'pipe'] });
  procs.push(app); let appErr = ''; app.stderr.on('data', d => { appErr += d; });
  ok(await until(() => events().find(e => e.type === 'listening'), 20000, 'listener'), `companion pid ${app.pid} listening`);
  const info = JSON.parse(fs.readFileSync(path.join(NTT, 'companion.json'), 'utf8'));
  ok(info.port === APP_PORT && /^[\w-]{32,}$/.test(info.token), 'token file written in the app data dir');
  const state = () => fetch(`http://127.0.0.1:${APP_PORT}/v1/state`, { headers: { authorization: 'Bearer ' + info.token } }).then(r => r.json());
  ok((await fetch(`http://127.0.0.1:${APP_PORT}/v1/state`)).status === 401, 'listener rejects requests without the token');

  // 3) a short task never opens the game
  await notify('codex', 'start'); await sleep(600); await notify('codex', 'stop'); await sleep(2600);
  ok(!events().some(e => e.type === 'window-open'), 'short codex task (0.6 s < 2 s debounce): no window');

  // 4) a long task opens the game after the debounce
  await notify('claude', 'start');
  ok((await state()).sessions.some(s => s.tool === 'claude' && s.state === 'working'), 'claude session is working');
  const open = await until(() => events().find(e => e.type === 'window-open'), 6000, 'window-open');
  ok(open && /[?&]quick=1/.test(open.url) && /[?&]src=claude/.test(open.url) && open.url.startsWith(`http://127.0.0.1:${GAME_PORT}`), 'game window opened with ?quick=1&src=claude: ' + (open && open.url));
  ok(open && open.bounds.width === 520 && open.bounds.height === 340, 'window is 520x340');
  ok(await until(() => events().find(e => e.type === 'game:game-loaded'), 20000, 'game load'), 'real game loaded in the window');
  ok(await until(() => events().find(e => e.type === 'game:postMessage' && e.data.type === 'mesai:generating'), 8000, 'generating'), 'postMessage mesai:generating delivered');
  await sleep(3000); // let the quick round start

  // 5) wait = "needs your input", the match keeps going
  await notify('claude', 'wait');
  ok(await until(() => events().find(e => e.type === 'game:banner' && e.data.cls === 'wait'), 4000, 'wait banner'), 'wait banner shown: ' + (events().find(e => e.type === 'game:banner') || {}).data?.text);
  ok(!events().some(e => e.type === 'window-closed') && (await state()).window, 'window still open after wait');

  // 6) stop -> answer ready into the game, banner, attention
  await notify('claude', 'stop');
  ok(await until(() => events().find(e => e.type === 'game:postMessage' && e.data.type === 'mesai:answer-ready' && e.data.src === 'claude'), 5000, 'answer-ready'), 'postMessage mesai:answer-ready delivered');
  const ban = await until(() => events().find(e => e.type === 'game:banner' && e.data.cls === 'ok'), 4000, 'done banner');
  ok(ban && /Claude Code finished/.test(ban.data.text), 'banner: ' + (ban && ban.data.text));
  ok(await until(() => events().find(e => e.type === 'game:ack'), 6000, 'ack from the game'), 'the real game acknowledged answer-ready (mesai:ack)');
  ok(events().some(e => e.type === 'os-notification' && /finished/.test(e.title)), 'OS notification requested');
  const st = await state();
  ok(st.window && st.sessions.length === 0, 'window stays open after stop; no active sessions');

  // 7) privacy: the secret never shows up anywhere the app wrote
  const written = [TLOG, path.join(NTT, 'events.log'), path.join(NTT, 'companion.json')].map(f => fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '').join('\n');
  ok(!written.includes('SECRET_PROMPT'), 'SECRET_PROMPT appears in no log');
  ok(fs.readFileSync(path.join(NTT, 'events.log'), 'utf8').trim().split('\n').every(l => { const o = JSON.parse(l); return Object.keys(o).sort().join() === 'at,event,session,tool'; }), 'events.log holds only {at, tool, event, session}');
  // 8) screenshots for a visual check (settings page + game window), via the test hook
  await fetch(`http://127.0.0.1:${APP_PORT}/v1/open`, { method: 'POST', headers: { authorization: 'Bearer ' + info.token, 'content-type': 'application/json' }, body: '{"src":"testshot"}' });
  const shots = await until(() => { const s = events().filter(e => e.type === 'shot'); return s.length >= 2 && s; }, 8000, 'screenshots');
  ok(shots, 'screenshots: ' + (shots ? shots.map(s => s.file).join(', ') : 'none'));
  if (failed) console.log('--- app stderr ---\n' + appErr.slice(-3000));
} catch (e) { console.log('FAIL exception', e); failed++; }
cleanup();
console.log(failed ? `\n${failed} check(s) failed` : '\nall e2e checks passed');
process.exit(failed ? 1 : 0);
