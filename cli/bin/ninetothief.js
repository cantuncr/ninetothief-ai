#!/usr/bin/env node
// ninetothief (alias nine2thief) — play a quick round of Nine to Thief while a long command or an AI agent is working.
// No dependencies, Node 18+. Privacy: never reads prompts, command output or stdin of hooks; the only thing sent to
// the game server is a random session token plus "start" / "done" (and an ok flag) events.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn } = require('child_process');

const DEFAULT_SERVER = 'https://ninetothief.example.com'; // TODO(owner): the public game server once it is deployed
const STATE_DIR = process.env.NINETOTHIEF_HOME || process.env.MESAI_WAIT_HOME || path.join(os.homedir(), '.ninetothief');
const STATE_FILE = path.join(STATE_DIR, 'state.json');
const HOOK_DELAY = 15; // seconds a Claude prompt must run before the game opens (short answers never open it)
const MARKS = ['ninetothief', 'nine2thief', 'mesai-wait']; // every hook command we install contains one of these, so uninstall finds exactly ours

// ---------------------------------------------------------------- small helpers
const out = (...a) => process.stderr.write('[ninetothief] ' + a.join(' ') + '\n'); // stderr: never mixes with the wrapped command's stdout
function readState() { try { return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')); } catch (e) { return {}; } }
function writeState(s) { fs.mkdirSync(STATE_DIR, { recursive: true }); const tmp = STATE_FILE + '.' + process.pid; fs.writeFileSync(tmp, JSON.stringify(s, null, 2)); fs.renameSync(tmp, STATE_FILE); }
function updateState(f) { const s = readState(); f(s); writeState(s); return s; }
function token() { const s = readState(); if (s.tok && /^[A-Za-z0-9_-]{16,64}$/.test(s.tok)) return s.tok; const tok = crypto.randomBytes(18).toString('base64url'); updateState(x => { x.tok = tok; }); return tok; }
function serverUrl(opts) { return String(opts.server || process.env.NINETOTHIEF_SERVER || process.env.MESAI_SERVER || readState().server || DEFAULT_SERVER).replace(/\/+$/, '').replace(/^(?!https?:\/\/)/, 'https://'); }
function gameUrl(opts, tok, src) { return `${serverUrl(opts)}/?quick=1&src=${encodeURIComponent(src)}&ntok=${encodeURIComponent(tok)}`; }
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function notify(opts, ev, extra = {}) {
  try {
    const r = await fetch(serverUrl(opts) + '/notify', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(Object.assign({ tok: token(), ev }, extra)), signal: AbortSignal.timeout(4000) });
    return r.ok ? await r.json() : null;
  } catch (e) { return null; }
}
async function listeners(opts) { // how many game tabs are subscribed to our token
  try { const r = await fetch(serverUrl(opts) + '/notify?tok=' + encodeURIComponent(token()), { signal: AbortSignal.timeout(3000) }); return r.ok ? (await r.json()).subs | 0 : 0; } catch (e) { return 0; }
}

// open the game: a small app-style Chrome/Edge/Brave window if one is installed, otherwise the default browser
function openGame(url) {
  if (process.env.NINETOTHIEF_NO_OPEN || process.env.MESAI_WAIT_NO_OPEN) { out('(not opening, NINETOTHIEF_NO_OPEN) ' + url); return; }
  const W = 560, H = 400, app = [`--app=${url}`, `--window-size=${W},${H}`, '--new-window'];
  const run = (cmd, args, fallback) => {
    let done = false; const p = spawn(cmd, args, { stdio: 'ignore', detached: true, windowsHide: true });
    p.on('error', () => { if (!done) { done = true; fallback && fallback(); } });
    p.on('exit', code => { if (!done && code) { done = true; fallback && fallback(); } });
    p.unref();
  };
  if (process.platform === 'darwin') {
    const apps = ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'].filter(a => fs.existsSync(`/Applications/${a}.app`) || fs.existsSync(path.join(os.homedir(), `Applications/${a}.app`)));
    if (apps.length) return run('open', ['-na', apps[0], '--args', ...app], () => run('open', [url]));
    return run('open', [url]);
  }
  if (process.platform === 'win32') return run('cmd', ['/c', 'start', '""', 'chrome', ...app], () => run('cmd', ['/c', 'start', '""', 'msedge', ...app], () => run('cmd', ['/c', 'start', '""', url])));
  const tryL = (list) => list.length ? run(list[0], app, () => tryL(list.slice(1))) : run('xdg-open', [url]);
  tryL(['google-chrome', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser']);
}
// open a window, or (if the game is already open somewhere) just tell it a new wait started
async function wake(opts, src) {
  const n = await listeners(opts);
  if (n > 0) { await notify(opts, 'start', { src }); return 'woke'; }
  openGame(gameUrl(opts, token(), src));
  await notify(opts, 'start', { src });
  return 'opened';
}

// ---------------------------------------------------------------- args
function parse(argv) {
  const o = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--') { o.cmd = argv.slice(i + 1); break; }
    if (a === '--server') o.server = argv[++i];
    else if (a.startsWith('--server=')) o.server = a.slice(9);
    else if (a === '--after') o.after = +argv[++i];
    else if (a.startsWith('--after=')) o.after = +a.slice(8);
    else if (a === '--delay') o.delay = +argv[++i];
    else if (a.startsWith('--delay=')) o.delay = +a.slice(8);
    else if (a === '--src') o.src = argv[++i];
    else if (a === '--no-open') o.noOpen = true;
    else if (a === '--all') o.all = true;
    else if (a === '--yes' || a === '-y') o.yes = true;
    else if (a === '--ok') o.ok = true;
    else if (a === '--fail') o.ok = false;
    else if (a === '-h' || a === '--help') o.help = true;
    else if (!o._.length && !a.startsWith('-') && !COMMANDS.has(a)) { o.cmd = argv.slice(i); break; } // ninetothief make build
    else o._.push(a);
  }
  return o;
}
const COMMANDS = new Set(['hook', 'open', 'notify', 'config', 'help', 'token', 'setup', 'integrate', 'unintegrate', 'uninstall', 'integrations']);
const HELP = `ninetothief (or nine2thief) — play Nine to Thief: Quick Shift while you wait

  ninetothief setup               find your AI tools (Claude Code, Copilot, Cursor, Codex, Gemini, ...) and connect them
  ninetothief integrate <tool>|--all     connect one tool / all found tools (shows the diff, asks y/N, backs up)
  ninetothief uninstall <tool>|--all     remove our hooks again (alias: unintegrate)
  ninetothief integrations        list supported tools and what is connected
  ninetothief -- <command...>      run a command; if it takes longer than --after s (default 3), open the game;
                                  when it ends, the game shows "your command finished" and the exit code is kept
  ninetothief open                open the game now (Quick Play, small window)
  ninetothief notify start|done [--ok|--fail] [--src name]   send an event to your open game window
  ninetothief hook install [--delay N] [--yes]  add Claude Code hooks to ~/.claude/settings.json (shows the diff, asks y/N)
  ninetothief hook uninstall [--yes]            remove them again
  ninetothief config server <url> set the game server (or env NINETOTHIEF_SERVER, or --server <url>)

Privacy: no prompt text, command output or file contents ever leave your machine. The server only sees a random
session token and start/done events.`;

// ---------------------------------------------------------------- wrap a command
async function wrap(o) {
  const cmd = o.cmd; if (!cmd || !cmd.length) { out('nothing to run. Usage: ninetothief -- <command...>'); return 2; }
  const t0 = Date.now(), after = Number.isFinite(o.after) ? o.after : 3, src = o.src || 'cli';
  const child = spawn(cmd[0], cmd.slice(1), { stdio: 'inherit', shell: process.platform === 'win32' });
  let opened = false;
  const timer = setTimeout(async () => {
    if (o.noOpen) { await notify(o, 'start', { src }); opened = true; return; }
    const how = await wake(o, src); opened = true; out(how === 'woke' ? 'your game window got a heads-up' : 'opened the game - play a round while it runs');
  }, Math.max(0, after) * 1000);
  const fwd = sig => { try { child.kill(sig); } catch (e) { } };
  process.on('SIGINT', () => fwd('SIGINT')); process.on('SIGTERM', () => fwd('SIGTERM'));
  const code = await new Promise(res => {
    child.on('error', e => { out(`could not start ${cmd[0]}: ${e.message}`); res(127); });
    child.on('exit', (c, sig) => res(c === null ? 128 + (os.constants.signals[sig] || 1) : c));
  });
  clearTimeout(timer);
  const secs = ((Date.now() - t0) / 1000).toFixed(1);
  if (opened) { const r = await notify(o, 'done', { ok: code === 0, src }); if (!r) out('could not reach the game server for the "done" notification'); }
  out(`command finished with exit code ${code} after ${secs}s`);
  return code;
}

// ---------------------------------------------------------------- Claude Code hooks
function settingsPath() { return path.join(process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude'), 'settings.json'); }
function selfCommand(sub) {
  const script = path.resolve(__filename);
  if (/[\\/]_npx[\\/]/.test(script)) return `npx -y ninetothief ${sub}`; // npx cache can vanish: resolve again each time
  return `node ${JSON.stringify(script)} ${sub}`;
}
const isOurs = h => h && typeof h.command === 'string' && MARKS.some(k => h.command.includes(k));
function withoutOurs(groups) { // keep other people's hooks untouched; drop our handlers and groups that become empty
  return (groups || []).map(g => Object.assign({}, g, { hooks: (g.hooks || []).filter(h => !isOurs(h)) })).filter(g => g.hooks.length);
}
function lineDiff(a, b) { // tiny LCS line diff, enough to show what changes
  const A = a.split('\n'), B = b.split('\n'), n = A.length, m = B.length, L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const o = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { o.push('  ' + A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) o.push('- ' + A[i++]); else o.push('+ ' + B[j++]); }
  while (i < n) o.push('- ' + A[i++]); while (j < m) o.push('+ ' + B[j++]);
  // only changed lines with 2 lines of context
  const keep = new Set(); o.forEach((l, k) => { if (l[0] !== ' ') for (let d = -2; d <= 2; d++) keep.add(k + d); });
  const res = []; let last = -1; o.forEach((l, k) => { if (keep.has(k)) { if (last >= 0 && k > last + 1) res.push('  ...'); res.push(l); last = k; } });
  return res.join('\n');
}
async function ask(q) {
  if (!process.stdin.isTTY) return false;
  const rl = require('readline').createInterface({ input: process.stdin, output: process.stderr });
  return new Promise(r => rl.question(q, a => { rl.close(); r(/^y(es)?$/i.test(a.trim())); }));
}
async function editSettings(o, change) {
  const file = settingsPath(); let raw = '', cfg = {};
  if (fs.existsSync(file)) { raw = fs.readFileSync(file, 'utf8'); try { cfg = raw.trim() ? JSON.parse(raw) : {}; } catch (e) { out(`${file} is not valid JSON, not touching it: ${e.message}`); return 1; } }
  const before = JSON.stringify(cfg, null, 2), next = change(JSON.parse(before)), after = JSON.stringify(next, null, 2);
  if (before === after) { out('nothing to change in ' + file); return 0; }
  process.stderr.write(`\n${file}\n${lineDiff(before, after)}\n\n`);
  if (!o.yes && !(await ask('Apply this change? [y/N] '))) { out('cancelled, nothing written'); return 1; }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (raw) fs.writeFileSync(file + '.ninetothief.bak', raw);
  fs.writeFileSync(file, after + '\n');
  out('saved' + (raw ? ` (backup: ${path.basename(file)}.ninetothief.bak)` : ''));
  return 0;
}
async function hookInstall(o) {
  const delay = Number.isFinite(o.delay) ? Math.max(0, o.delay) : HOOK_DELAY;
  if (/[\\/]_npx[\\/]/.test(__filename)) out('note: running from the npx cache, so the hooks will call "npx -y ninetothief". For faster hooks: npm i -g ninetothief, then install again.');
  updateState(s => { s.hookDelay = delay; if (o.server) s.server = o.server; });
  return editSettings(o, cfg => {
    const H = cfg.hooks = cfg.hooks || {};
    H.UserPromptSubmit = withoutOurs(H.UserPromptSubmit).concat([{ hooks: [{ type: 'command', command: selfCommand('hook prompt'), timeout: 10 }] }]);
    H.Stop = withoutOurs(H.Stop).concat([{ hooks: [{ type: 'command', command: selfCommand('hook stop'), timeout: 10 }] }]);
    return cfg;
  });
}
async function hookUninstall(o) {
  return editSettings(o, cfg => {
    const H = cfg.hooks; if (!H) return cfg;
    for (const ev of ['UserPromptSubmit', 'Stop']) { if (!H[ev]) continue; H[ev] = withoutOurs(H[ev]); if (!H[ev].length) delete H[ev]; }
    if (!Object.keys(H).length) delete cfg.hooks;
    return cfg;
  });
}
// `setup` replaces the older `hook install` entries (they would fire next to the new ntt-notify ones): offer to remove
async function legacyClaude(o) {
  let raw = ''; try { raw = fs.readFileSync(settingsPath(), 'utf8'); } catch (e) { return; }
  if (!/hook (prompt|stop)/.test(raw) || !MARKS.some(m => raw.includes(m))) return;
  out('older ninetothief Claude Code hooks found (from `hook install`); they are replaced by the new ones.');
  await hookUninstall(o);
}
// UserPromptSubmit: return at once (no stdout: it would be added to Claude's context) and debounce in a detached child
function hookPrompt(o) {
  const src = String((o && o.src) || 'claude').replace(/[^a-z0-9-]/gi, '').slice(0, 24) || 'claude';
  const id = crypto.randomBytes(6).toString('hex');
  updateState(s => { s.prompt = { id, at: Date.now() }; });
  const child = spawn(process.execPath, [__filename, 'hook', '_debounce', id, '--src', src], { detached: true, stdio: 'ignore', windowsHide: true });
  child.unref();
  return 0;
}
async function hookDebounce(o, id) {
  const s0 = readState(), delay = (Number.isFinite(s0.hookDelay) ? s0.hookDelay : HOOK_DELAY) * 1000;
  await sleep(delay);
  const s = readState();
  if (!s.prompt || s.prompt.id !== id) return 0;                 // a newer prompt took over
  if (s.stop && s.stop.at >= s.prompt.at) return 0;              // Claude already answered: short answer, no game
  await wake(o, o.src || 'claude');
  updateState(x => { x.woken = id; });
  return 0;
}
async function hookStop(o) {
  const s = updateState(x => { x.stop = { at: Date.now() }; });
  if (s.prompt && s.woken === s.prompt.id) { await notify(o, 'done', { ok: true, src: o.src || 'claude' }); updateState(x => { x.woken = null; }); }
  return 0;
}

// ---------------------------------------------------------------- main
async function main() {
  const o = parse(process.argv.slice(2));
  if (o.help || (!o.cmd && !o._.length)) { process.stderr.write(HELP + '\n'); return o.help ? 0 : 2; }
  if (o.cmd) return wrap(o);
  const [c, a, b] = o._;
  if (c === 'open') { openGame(gameUrl(o, token(), o.src || 'cli')); return 0; }
  if (c === 'token') { process.stdout.write(token() + '\n'); return 0; }
  if (c === 'notify') { if (!['start', 'done', 'wake'].includes(a)) { out('usage: ninetothief notify start|done [--ok|--fail]'); return 2; } const r = await notify(o, a, { src: o.src || 'cli', ok: o.ok }); out(r ? `sent (${r.subs} game window${r.subs === 1 ? '' : 's'} listening)` : 'server not reachable'); return r ? 0 : 1; }
  if (c === 'config' && a === 'server' && b) { updateState(s => { s.server = b; }); out('server set to ' + serverUrl({ server: b })); return 0; }
  if (['setup', 'integrate', 'unintegrate', 'uninstall', 'integrations'].includes(c)) {
    const I = require('./integrate');
    if (c === 'setup') return I.setup(o, legacyClaude);
    if (c === 'integrate') return I.integrate(o, o._.slice(1));
    if (c === 'integrations') return I.list();
    return I.unintegrate(o, o._.slice(1));
  }
  if (c === 'hook') {
    if (a === 'install') return hookInstall(o);
    if (a === 'uninstall') return hookUninstall(o);
    if (a === 'prompt') return hookPrompt(o);
    if (a === '_debounce') return hookDebounce(o, b);
    if (a === 'stop') return hookStop(o);
  }
  process.stderr.write(HELP + '\n'); return 2;
}
main().then(code => process.exit(code), e => { out(e && e.stack || e); process.exit(1); }); // exit now: fetch keep-alive sockets would hold the process
