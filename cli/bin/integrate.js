// `ninetothief setup` (onboarding wizard), `integrate <tool>|--all`, `unintegrate|uninstall <tool>|--all`, `integrations`.
// Uses the same installers as the companion app (companion/adapters, bundled into lib/ when packed).
// Every file change: show the diff, ask y/N, back up, merge without touching the user's own hooks.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), { spawn } = require('child_process');

function adapters() {
  for (const p of [path.join(__dirname, '..', 'lib', 'adapters'), path.join(__dirname, '..', '..', '..', 'companion', 'adapters')]) {
    if (fs.existsSync(path.join(p, 'index.js'))) return require(p);
  }
  throw new Error('adapters not found (run `node companion/scripts/sync.js`)');
}
const COMPANION_URL = 'https://ninetothief.onrender.com/landing/#p-desk'; // landing section with the companion download
const out = s => process.stderr.write(s + '\n');
const HOTKEY = process.platform === 'darwin' ? '⌥⌘9' : 'Ctrl+Alt+9';

let rl = null;
function ask(q, def) { // def: default answer when the user just presses Enter
  if (!process.stdin.isTTY) return Promise.resolve('');
  rl = rl || require('readline').createInterface({ input: process.stdin, output: process.stderr });
  return new Promise(r => rl.question(q, a => r(a.trim() || def || '')));
}
const yes = a => /^y(es)?$/i.test(a);
function done() { if (rl) { rl.close(); rl = null; } }

function ctx() { const A = adapters(); return { A, c: A.context({}) }; }

// diff + y/N per tool (o.yes skips the question, for scripts)
function confirmer(o, verb) {
  return async p => {
    for (const ch of p.changes) out(`\n${ch.file}\n${ch.diff}`);
    if (p.notes) out('\nnote: ' + p.notes);
    if (o.yes) return true;
    if (!process.stdin.isTTY) { out('not a terminal: run again with --yes to apply'); return false; }
    return yes(await ask(`\n${verb} ${p.name}? [y/N] `, 'n'));
  };
}
function runtimeArgv() { // how ntt-notify should start this CLI when the companion is not running
  const me = path.resolve(__dirname, 'ninetothief.js');
  if (/[\\/]_npx[\\/]/.test(me)) { const npx = path.join(path.dirname(process.execPath), process.platform === 'win32' ? 'npx.cmd' : 'npx'); return [fs.existsSync(npx) ? npx : 'npx', '-y', 'ninetothief']; }
  return [process.execPath, me];
}
function writeFallback(c) {
  fs.mkdirSync(c.nttHome, { recursive: true });
  fs.writeFileSync(path.join(c.nttHome, 'fallback.json'), JSON.stringify({ argv: runtimeArgv(), note: 'used by ntt-notify when the companion app is not running' }, null, 2) + '\n');
}
function companionRunning(c) {
  let info; try { info = JSON.parse(fs.readFileSync(path.join(c.nttHome, 'companion.json'), 'utf8')); } catch (e) { return Promise.resolve(false); }
  return new Promise(res => {
    const req = http.get({ host: '127.0.0.1', port: info.port, path: '/v1/ping', timeout: 400, headers: { authorization: 'Bearer ' + info.token } }, r => { r.resume(); res(r.statusCode === 200); });
    req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); });
  });
}
function openUrl(url) {
  if (process.env.NINETOTHIEF_NO_OPEN) { out('(not opening, NINETOTHIEF_NO_OPEN) ' + url); return; }
  const [cmd, args] = process.platform === 'darwin' ? ['open', [url]] : process.platform === 'win32' ? ['cmd', ['/c', 'start', '""', url]] : ['xdg-open', [url]];
  try { spawn(cmd, args, { stdio: 'ignore', detached: true }).unref(); } catch (e) { out(url); }
}

async function integrate(o, ids) {
  const { A, c } = ctx();
  if (o.all) ids = A.list(c).filter(x => x.detected).map(x => x.id);
  if (!ids.length) { out('usage: ninetothief integrate <tool>|--all   (tools: ' + A.TOOLS.map(t => t.id).join(', ') + ')'); return 2; }
  let code = 0;
  for (const id of ids) {
    try {
      const r = await A.install(c, id, { confirm: confirmer(o, 'Connect') });
      out(r.cancelled ? `${id}: skipped` : r.changed ? `${id}: connected` : `${id}: already connected`);
      if (r.changed && r.notes) out('  → ' + r.notes);
    } catch (e) { out(`${id}: ${e.message}`); code = 1; }
  }
  writeFallback(c);
  done(); return code;
}
async function unintegrate(o, ids) {
  const { A, c } = ctx();
  if (o.all) ids = A.list(c).filter(x => x.integrated).map(x => x.id);
  if (!ids.length) { out(o.all ? 'nothing is connected' : 'usage: ninetothief uninstall <tool>|--all'); return o.all ? 0 : 2; }
  let code = 0;
  for (const id of ids) {
    try { const r = await A.uninstall(c, id, { confirm: confirmer(o, 'Disconnect') }); out(r.cancelled ? `${id}: kept` : r.changed ? `${id}: removed` : `${id}: nothing to remove`); }
    catch (e) { out(`${id}: ${e.message}`); code = 1; }
  }
  done(); return code;
}
function list() {
  const { A, c } = ctx();
  for (const x of A.list(c)) out(`${x.integrated ? '●' : '○'} ${x.id.padEnd(12)} ${x.name}${x.beta ? '  [beta]' : ''}  ${x.detected ? 'installed' : 'not found'}${x.integrated ? ', connected' : ''}`);
  return 0;
}

// ---------------------------------------------------------------- the wizard
async function setup(o, legacy) {
  const { A, c } = ctx();
  out('\n🕵️  Nine to Thief — play while your AI works\n');
  const all = A.list(c), found = all.filter(x => x.detected && !x.integrated), already = all.filter(x => x.integrated);
  if (already.length) out('Already connected: ' + already.map(x => x.name + ' ✓').join(', '));
  if (!found.length) out(already.length ? 'No other AI tools found.' : 'No supported AI tools found on this machine. (Run `ninetothief integrations` to see the list.)');
  let chosen = [];
  if (found.length) {
    out('Found: ' + found.map((x, i) => `${i + 1}) ${x.name} ✓${x.beta ? ' (beta)' : ''}`).join(', '));
    const a = o.yes ? 'y' : await ask(`Connect ${found.length > 1 ? 'all of them' : 'it'}? [Y/n, or numbers like "1 3"] `, 'y');
    if (/^\s*[\d ,]+\s*$/.test(a)) chosen = a.split(/[ ,]+/).map(n => found[+n - 1]).filter(Boolean);
    else if (!/^n(o)?$/i.test(a)) chosen = found;
    if (!process.stdin.isTTY && !o.yes) { chosen = []; out('(not a terminal: run `npx ninetothief setup --yes` to connect everything found)'); }
  }
  for (const x of chosen) {
    out(`\n── ${x.name}${x.beta ? `  [beta: ${x.beta}]` : ''}`);
    try {
      const r = await A.install(c, x.id, { confirm: confirmer(o, 'Connect') });
      out(r.cancelled ? '  skipped' : r.changed ? '  ✓ connected' : '  already connected');
      if (r.changed && r.notes) out('  → ' + r.notes);
    } catch (e) { out('  ✗ ' + e.message); }
  }
  writeFallback(c);
  done();
  if (legacy) await legacy(o); // older `ninetothief hook install` entries would fire twice

  // companion: optional
  const running = await companionRunning(c);
  if (running) out('\nCompanion app: running ✓');
  else {
    out(`\nOptional: the Nine to Thief Companion app (tray icon, always-on-top game window, ${HOTKEY} hotkey, works with
desktop chat apps via the hotkey). Without it, the game opens in a small browser app window instead.`);
    const a = o.yes ? 'n' : await ask('Open the companion download page? [y/N] ', 'n');
    if (yes(a)) openUrl(COMPANION_URL);
  }
  done();
  out(`
How it works now
  • When your AI works for more than a few seconds, a small game window opens (Quick Shift: 90-second rounds).
  • When it finishes you see "✅ <tool> finished"; if it needs your approval you see "needs your input".
  • ${running ? `${HOTKEY} shows/hides the game any time (also for Claude, ChatGPT and Perplexity desktop apps).` : `With the companion app, ${HOTKEY} shows/hides the game any time.`}
  • Any long command: ninetothief -- <cmd>      (e.g. ninetothief -- npm test)
  • Undo everything:  ninetothief uninstall --all
  • Privacy: hooks send only "start/stop/wait" + the tool name. Prompts and answers are never read.
`);
  return 0;
}

module.exports = { setup, integrate, unintegrate, list };
