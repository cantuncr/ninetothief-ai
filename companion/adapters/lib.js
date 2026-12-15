// Shared helpers for the integration installers. No dependencies.
// Every change goes through plan() -> diff -> confirm -> apply(), with a backup and a record of what we wrote, so that
// uninstall can restore the original file byte-for-byte (or remove exactly our entries if the user edited it since).
'use strict';
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto');

const MARK = 'ntt-notify';            // every hook command we write contains this; uninstall removes exactly these
const BAK = '.ntt.bak';               // backup suffix written next to a file before our first change

const sha = s => crypto.createHash('sha256').update(s).digest('hex');
function read(file) { try { return fs.readFileSync(file, 'utf8'); } catch (e) { return null; } }
function exists(p) { try { fs.accessSync(p); return true; } catch (e) { return false; } }

// ---------------------------------------------------------------- context (paths, env, how to call notify)
function context(o = {}) {
  const env = o.env || process.env, platform = o.platform || process.platform;
  const home = o.home || env.HOME || env.USERPROFILE || os.homedir();
  const nttHome = env.NTT_HOME || path.join(home, '.ntt');
  const win = platform === 'win32';
  const bin = path.join(nttHome, 'bin');
  const notify = path.join(bin, win ? 'ntt-notify.cmd' : 'ntt-notify');
  const q = s => win ? `"${s}"` : `'${String(s).replace(/'/g, `'\\''`)}'`;
  return {
    env, platform, home, nttHome, win, bin, notify,
    xdgConfig: env.XDG_CONFIG_HOME || path.join(home, '.config'),
    appData: env.APPDATA || path.join(home, 'AppData', 'Roaming'),
    // shell command string that a hook runs
    cmd: (tool, ev, extra = '') => `${q(notify)} ${tool} ${ev}${extra ? ' ' + extra : ''}`,
    // argv form for plugins that spawn directly (opencode, amp)
    argv: (tool, ev) => [notify, tool, ev],
    statePath: path.join(nttHome, 'integrations.json'),
    which: bin => onPath(bin, env, platform),
  };
}
function onPath(bin, env, platform) {
  const dirs = String(env.PATH || '').split(path.delimiter).filter(Boolean);
  const exts = platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const d of dirs) for (const e of exts) if (exists(path.join(d, bin + e))) return path.join(d, bin + e);
  return null;
}

// ---------------------------------------------------------------- notify binary install (~/.ntt/bin)
function notifySources() {
  const cands = [path.join(__dirname, '..', 'notify'), path.join(__dirname, 'notify')];
  for (const d of cands) if (exists(path.join(d, 'ntt-notify.js'))) return d;
  throw new Error('ntt-notify sources not found next to the adapters');
}
function installNotify(ctx, runtime) {
  const src = notifySources();
  fs.mkdirSync(ctx.bin, { recursive: true });
  const rt = runtime || process.execPath; // node, or the Electron binary (the wrapper sets ELECTRON_RUN_AS_NODE=1)
  fs.writeFileSync(path.join(ctx.bin, 'ntt-notify.js'), fs.readFileSync(path.join(src, 'ntt-notify.js')));
  const sh = fs.readFileSync(path.join(src, 'ntt-notify'), 'utf8').replace(/^BAKED=""$/m, `BAKED='${rt.replace(/'/g, `'\\''`)}'`);
  fs.writeFileSync(path.join(ctx.bin, 'ntt-notify'), sh, { mode: 0o755 });
  const cmdf = fs.readFileSync(path.join(src, 'ntt-notify.cmd'), 'utf8').replace(/set "BAKED="/, `set "BAKED=${rt}"`);
  fs.writeFileSync(path.join(ctx.bin, 'ntt-notify.cmd'), cmdf);
  try { fs.chmodSync(path.join(ctx.bin, 'ntt-notify'), 0o755); fs.chmodSync(path.join(ctx.bin, 'ntt-notify.js'), 0o755); } catch (e) { }
  return ctx.bin;
}

// ---------------------------------------------------------------- JSON helpers
// detect the file's indent and final newline so our rewrite looks like the user's style
function style(text) {
  const m = text && /\n([ \t]+)\S/.exec(text);
  return { indent: m ? m[1] : 2, nl: text == null || /\n$/.test(text) || text === '' };
}
function parseJson(text, file) {
  if (text == null || !text.trim()) return {};
  try { return JSON.parse(text); } catch (e) {
    // allow // comments and trailing commas (VS Code style settings); we refuse to rewrite such files to keep comments safe
    const err = new Error(`${file} is not plain JSON (${e.message}). Not touching it; add the entries by hand (see README).`);
    err.code = 'EPARSE'; throw err;
  }
}
function dumpJson(obj, like) { const s = style(like); return JSON.stringify(obj, null, s.indent) + (s.nl ? '\n' : ''); }
const isOurs = h => !!h && JSON.stringify(h).includes(MARK);

// Claude-style map: { Event: [ {matcher?, hooks:[{type,command,...}]} ] }
// strip our handlers; drop only groups that WE emptied (a user's group that was already empty stays)
function stripGroups(list) {
  return list.map(g => g && Array.isArray(g.hooks) ? Object.assign({}, g, { hooks: g.hooks.filter(h => !isOurs(h)) }) : g)
    .filter((g, i) => !(g && Array.isArray(g.hooks) && !g.hooks.length && list[i].hooks.length));
}
function claudeMerge(map, events) {
  map = map || {};
  for (const ev of Object.keys(map)) if (Array.isArray(map[ev])) map[ev] = stripGroups(map[ev]); // idempotent re-install
  for (const [ev, groups] of Object.entries(events)) map[ev] = (Array.isArray(map[ev]) ? map[ev] : []).concat(groups);
  return map;
}
function claudeRemove(map) {
  if (!map) return map;
  for (const ev of Object.keys(map)) {
    if (!Array.isArray(map[ev])) continue;
    const had = map[ev].length; map[ev] = stripGroups(map[ev]);
    if (had && !map[ev].length) delete map[ev];
  }
  return map;
}
// flat map: { event: [ {command,...} ] } (Cursor, Copilot, Windsurf, Antigravity)
function flatMerge(map, events) {
  map = map || {};
  for (const ev of Object.keys(map)) if (Array.isArray(map[ev])) map[ev] = map[ev].filter(h => !isOurs(h));
  for (const [ev, list] of Object.entries(events)) map[ev] = (Array.isArray(map[ev]) ? map[ev] : []).concat(list);
  return map;
}
function flatRemove(map) {
  if (!map) return map;
  for (const ev of Object.keys(map)) { if (!Array.isArray(map[ev])) continue; map[ev] = map[ev].filter(h => !isOurs(h)); if (!map[ev].length) delete map[ev]; }
  return map;
}

// A target that edits one JSON file: mutate(obj) adds our entries, unmutate(obj) removes them.
function jsonTarget(file, mutate, unmutate) {
  return {
    file,
    apply(text) { const o = parseJson(text, file); const n = mutate(unmutate(o) || o) || o; return dumpJson(n, text); },
    remove(text) {
      if (text == null) return null;
      const o = parseJson(text, file); const n = unmutate(o) || o;
      return dumpJson(n, text);
    },
  };
}
// A target file that belongs entirely to us (plugin file, hook script): install writes it, uninstall deletes it.
function ownedTarget(file, content, mode) {
  return {
    file, owned: true, mode,
    apply(text) {
      if (text != null && !text.includes(MARK)) { const e = new Error(`${file} already exists and is not ours; not overwriting it.`); e.code = 'ECONFLICT'; throw e; }
      return content;
    },
    remove(text) { return text != null && text.includes(MARK) ? null : text; },
  };
}
// A marked text block appended to a config file (YAML). Uninstall cuts exactly the block.
const B0 = '# >>> ntt-notify (Nine to Thief) >>>', B1 = '# <<< ntt-notify (Nine to Thief) <<<';
function blockTarget(file, block, conflict) {
  const cut = t => t.replace(new RegExp(`\\n?${esc(B0)}[\\s\\S]*?${esc(B1)}\\n?`), m => m.startsWith('\n') && m.endsWith('\n') ? '\n' : '');
  return {
    file,
    apply(text) {
      const base = text == null ? '' : cut(text);
      const why = conflict && conflict(base); if (why) { const e = new Error(why); e.code = 'ECONFLICT'; throw e; }
      return base + (base && !base.endsWith('\n') ? '\n' : '') + `${B0}\n${block.trim()}\n${B1}\n`;
    },
    remove(text) { if (text == null) return null; const t = cut(text); return t === '' && text.startsWith(B0) ? null : t; },
  };
}
const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- line diff (for the y/N prompt)
function lineDiff(a, b) {
  const A = (a || '').split('\n'), B = (b || '').split('\n'), n = A.length, m = B.length;
  if (n * m > 4e6) return `(large file: ${n} -> ${m} lines)`;
  const L = Array.from({ length: n + 1 }, () => new Int32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1]);
  const o = []; let i = 0, j = 0;
  while (i < n && j < m) { if (A[i] === B[j]) { o.push('  ' + A[i]); i++; j++; } else if (L[i + 1][j] >= L[i][j + 1]) o.push('- ' + A[i++]); else o.push('+ ' + B[j++]); }
  while (i < n) o.push('- ' + A[i++]); while (j < m) o.push('+ ' + B[j++]);
  const keep = new Set(); o.forEach((l, k) => { if (l[0] !== ' ') for (let d = -2; d <= 2; d++) keep.add(k + d); });
  const res = []; let last = -1; o.forEach((l, k) => { if (keep.has(k)) { if (last >= 0 && k > last + 1) res.push('  ...'); res.push(l); last = k; } });
  return res.join('\n');
}

// ---------------------------------------------------------------- state (what we wrote, for exact uninstall)
function loadState(ctx) { try { return JSON.parse(fs.readFileSync(ctx.statePath, 'utf8')); } catch (e) { return { tools: {} }; } }
function saveState(ctx, s) { fs.mkdirSync(path.dirname(ctx.statePath), { recursive: true }); fs.writeFileSync(ctx.statePath, JSON.stringify(s, null, 2) + '\n'); }

// mkdir -p that reports which directories it created (so uninstall can remove exactly those, if empty)
function mkdirp(dir) {
  const made = []; let d = path.resolve(dir);
  while (!exists(d)) { made.unshift(d); const p = path.dirname(d); if (p === d) break; d = p; }
  for (const x of made) fs.mkdirSync(x);
  return made;
}

module.exports = { MARK, BAK, sha, read, exists, context, installNotify, notifySources, parseJson, dumpJson, isOurs, claudeMerge, claudeRemove, flatMerge, flatRemove, jsonTarget, ownedTarget, blockTarget, lineDiff, loadState, saveState, mkdirp, style };
