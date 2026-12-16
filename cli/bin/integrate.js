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
const { C, width, pad, wrap, box, cols, tilde, color, pixels, beside } = require('./ui');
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
    for (const ch of p.changes) out(`\n${C.bold(tilde(ch.file))}\n${colorDiff(ch.diff)}`);
    if (p.notes) out('\n' + C.gold('note: ') + p.notes);
    if (o.yes) return true;
    if (!process.stdin.isTTY) { out('not a terminal: run again with --yes to apply'); return false; }
    return yes(await ask(`\n${verb} ${C.bold(p.name)}? [y/N] `, 'n'));
  };
}
const colorDiff = d => String(d).split('\n').map(l => l.startsWith('+') ? C.green(l) : l.startsWith('-') ? C.red(l) : C.dim(l)).join('\n');
// silent consent (already given in the wizard): remember what would change, for the summary line
function recorder(rec) { return async p => { rec.files = p.changes.map(c => c.file); rec.hooks = p.changes.reduce((n, c) => n + (String(c.diff).match(/^\+.*ntt-notify'? \w+ (start|stop|wait)/gm) || []).length, 0); return true; }; }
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
  const { A, c } = ctx(), all = A.list(c), w = Math.max(...all.map(x => width(x.name)));
  out('');
  for (const x of all) out(`  ${x.integrated ? C.green('●') : x.detected ? C.gold('○') : C.dim('○')}  ${pad(x.name, w)}  ${x.integrated ? C.green('connected') : x.detected ? 'installed' : C.dim('not found')}${x.beta ? C.dim('  beta') : ''}  ${C.dim(x.id)}`);
  out(C.dim(`\n  connect: ninetothief integrate <id>   ·   remove: ninetothief uninstall <id>\n`));
  return 0;
}

// ---------------------------------------------------------------- the wizard
let ART = null; try { ART = require('./art'); } catch (e) { }
// logo + three of the office crew in pixel art (colour terminals ≥ 76 columns), else a plain box
function banner(W) {
  const tag = [C.red(C.bold('NINE TO THIEF')), C.cream('play while your AI works'), C.dim('A 90-second party game pops up'), C.dim('while your agent is busy, and'), C.dim('tells you the moment it is done.')];
  if (!ART || !color || cols() < 76 || process.env.NINETOTHIEF_NO_ART) return box([tag[0] + C.dim('  ·  ') + tag[1], C.dim('A 90-second party game pops up while your agent is busy,'), C.dim('and tells you the moment it is done.')], { min: Math.min(W, 62) });
  const logo = pixels(ART.logo), crew = beside(ART.cast.map(pixels), 1);
  const right = [...crew, '', ...tag.map(t => ' ' + t)];
  return beside([logo, (process.stderr.columns || 80) >= 110 ? beside([crew, tag.map(t => ' ' + t).concat(Array(2).fill(''))], 1) : crew], 3).map(l => '  ' + l).join('\n') + ((process.stderr.columns || 80) >= 110 ? '' : '\n\n' + tag.slice(0, 2).map(t => '  ' + t).join(C.dim('  ·  ')) + '\n' + '  ' + C.dim('A 90-second party game pops up while your agent is busy, and tells you the moment it is done.'));
}
async function setup(o, legacy) {
  const { A, c } = ctx(), W = cols() - 6;
  out('');
  out(banner(W));
  const all = A.list(c), found = all.filter(x => x.detected && !x.integrated), already = all.filter(x => x.integrated);
  const nameW = Math.max(12, ...found.concat(already).map(x => width(x.name)));
  out('\n  ' + C.bold('AI tools on this computer') + '\n');
  found.forEach((x, i) => out(`   ${C.gold(String(i + 1).padStart(2))}  ${pad(x.name, nameW)}${x.beta ? '  ' + C.dim('beta') : ''}`));
  for (const x of already) out(`   ${C.green(' ✓')}  ${pad(x.name, nameW)}  ${C.green('already connected')}`);
  if (!found.length && !already.length) out('   ' + C.dim('No supported AI tools found. Run `ninetothief integrations` to see the list.'));
  else if (!found.length) out('\n   ' + C.dim('Nothing new to connect.'));
  let chosen = [], review = false;
  if (found.length) {
    out('');
    for (const l of wrap('We add a few tiny hooks to each tool\'s settings file. They only send "start / stop / wait" and the tool name, never your prompts or code. Every file is backed up first (*.ntt.bak).', W)) out('  ' + C.dim(l));
    const n = found.length;
    out(`\n  ${C.bold(n > 1 ? `Connect all ${n}?` : `Connect ${found[0].name}?`)}  ${C.dim('Enter = yes · ' + (n > 1 ? '1 3 = pick · ' : '') + 'r = review changes · n = no')}`);
    const a = o.yes ? 'y' : await ask(`  ${C.gold('›')} `, 'y');
    if (/^\s*[\d ,]+\s*$/.test(a)) chosen = a.split(/[ ,]+/).map(k => found[+k - 1]).filter(Boolean);
    else if (/^r(eview)?$/i.test(a)) { chosen = found; review = true; }
    else if (!/^n(o)?$/i.test(a)) chosen = found;
    if (!process.stdin.isTTY && !o.yes) { chosen = []; out('  (not a terminal: run `npx ninetothief setup --yes` to connect everything found)'); }
  }
  const res = [];
  if (review) {
    for (const x of chosen) {
      out(`\n  ${C.gold('──')} ${C.bold(x.name)}${x.beta ? C.dim('  [beta: ' + x.beta + ']') : ''}`);
      const rec = {};
      try { const r = await A.install(c, x.id, { confirm: async p => { const ok = await confirmer(o, 'Connect')(p); if (ok) await recorder(rec)(p); return ok; } }); res.push({ x, r, rec }); }
      catch (e) { res.push({ x, err: e }); }
    }
  } else {
    for (const x of chosen) { const rec = {}; try { res.push({ x, r: await A.install(c, x.id, { confirm: recorder(rec) }), rec }); } catch (e) { res.push({ x, err: e }); } }
  }
  if (res.length) {
    out('\n  ' + C.bold('Connecting') + '\n');
    for (const { x, r, rec, err } of res) {
      if (err) { out(`   ${C.red('✗')}  ${pad(x.name, nameW)}  ${C.red(err.message)}`); continue; }
      if (r.cancelled) { out(`   ${C.dim('–')}  ${pad(x.name, nameW)}  ${C.dim('skipped')}`); continue; }
      const what = !r.changed ? C.dim('already connected') : C.dim(`${rec.hooks ? rec.hooks + ' hook' + (rec.hooks === 1 ? '' : 's') + '  ' : ''}${(rec.files || []).map(tilde).join(', ')}`);
      const warn = r.changed && r.notes;
      out(`   ${warn ? C.gold('!') : C.green('✓')}  ${pad(x.name, nameW)}  ${what}`);
      if (warn) wrap('One more step: ' + r.notes, W - 8).forEach((l, i) => out('      ' + (i ? '  ' : C.gold('↳ ')) + l));
      if (r.changed && x.beta && !review) wrap('beta: ' + x.beta, W - 8).forEach((l, i) => out('      ' + C.dim((i ? '  ' : '↳ ') + l)));
    }
    if (!review && res.some(e => e.r && e.r.changed)) out(C.dim('\n   Want to see exactly what changed? Each file has a backup next to it (*.ntt.bak).'));
  }
  writeFallback(c);
  done();
  if (legacy) await legacy(o); // older `ninetothief hook install` entries would fire twice

  // companion: optional
  const running = await companionRunning(c);
  if (running) out('\n  ' + C.green('✓') + ' Companion app is running');
  else {
    out('\n  ' + C.bold('Optional: the Companion app'));
    out('  ' + C.dim(`Tray icon · always-on-top game window · ${HOTKEY} hotkey · works with desktop chat apps.`));
    out('  ' + C.dim('Without it, the game opens in a small browser window.'));
    out(`  Open the download page? ${C.dim('[y/N]')}`);
    const a = o.yes ? 'n' : await ask(`  ${C.gold('›')} `, 'n');
    if (yes(a)) openUrl(COMPANION_URL);
  }
  done();
  const ok = res.filter(e => e.r && e.r.changed).length + already.length;
  const fin = box([
    C.bold('How it works'),
    `${C.gold('•')} Your AI works more than a few seconds  ${C.dim('→')}  a game window opens`,
    `${C.gold('•')} It finishes  ${C.dim('→')}  you see ${C.green('"<tool> finished"')}`,
    `${C.gold('•')} It needs your approval  ${C.dim('→')}  ${C.gold('"needs your input"')}`,
    `${C.gold('•')} ${running ? `${HOTKEY} shows / hides the game any time` : `With the companion app, ${HOTKEY} shows / hides the game`}`,
    '',
    `${C.dim('Any long command')}   ninetothief -- npm test`,
    `${C.dim('Undo everything')}    ninetothief uninstall --all`,
    `${C.dim('Privacy')}            only start / stop / wait + tool name`,
  ], { title: ok ? C.green('✓') + ' You\'re all set' : 'Nine to Thief', color: ok ? C.green : C.gold, min: Math.min(W, 62) });
  if (ART && color && ok && (process.stderr.columns || 80) >= 96 && !process.env.NINETOTHIEF_NO_ART) out('\n' + beside([fin.split('\n'), pixels(ART.wave)], 2).join('\n') + '\n');
  else out('\n' + fin + '\n');
  return 0;
}

module.exports = { setup, integrate, unintegrate, list };
