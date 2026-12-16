// Settings stored in ~/.ntt/settings.json (NTT_HOME overrides ~/.ntt). Env vars override for dev/tests.
'use strict';
const fs = require('fs'), os = require('os'), path = require('path');

const DEFAULTS = {
  gameUrl: 'https://ninetothief.onrender.com', // free Render server for now; swap for the final domain
  debounceSec: 12,          // a session must work this long before the game opens
  autoHideSec: 10,          // after the AI is done: hide the game this many seconds later unless you are playing (0 = keep it open)
  idleMin: 30,              // a start without stop for this long is marked idle
  hotkey: 'Alt+CommandOrControl+9',
  osNotifications: true,
  lang: 'auto',
  experimentalWatcher: false,
  usageEnabled: false,      // opt-in: read token counts from the AI tools' local logs (numbers only) for the panel
  pausedUntil: 0,
  window: null,             // {x,y,width,height}
};
function home(env = process.env) { return env.NTT_HOME || path.join(os.homedir(), '.ntt'); }
function file(env) { return path.join(home(env), 'settings.json'); }
function load(env = process.env) {
  let s = {}; try { s = JSON.parse(fs.readFileSync(file(env), 'utf8')); } catch (e) { }
  s = Object.assign({}, DEFAULTS, s);
  if (env.NTT_GAME_URL) s.gameUrl = env.NTT_GAME_URL;
  if (env.NTT_DEBOUNCE_SEC) s.debounceSec = Number(env.NTT_DEBOUNCE_SEC);
  return s;
}
function save(s, env = process.env) {
  const f = file(env); fs.mkdirSync(path.dirname(f), { recursive: true });
  const keep = {}; for (const k of Object.keys(DEFAULTS)) if (s[k] !== undefined) keep[k] = s[k];
  fs.writeFileSync(f, JSON.stringify(keep, null, 2) + '\n');
}
function validate(patch) {
  const out = {};
  if ('gameUrl' in patch) { const u = new URL(String(patch.gameUrl)); if (!/^https?:$/.test(u.protocol)) throw new Error('game URL must be http(s)'); out.gameUrl = u.href.replace(/\/$/, ''); }
  if ('debounceSec' in patch) out.debounceSec = Math.max(0, Math.min(600, Number(patch.debounceSec) || 0));
  if ('autoHideSec' in patch) out.autoHideSec = Math.max(0, Math.min(600, Number(patch.autoHideSec) || 0));
  if ('idleMin' in patch) out.idleMin = Math.max(1, Math.min(600, Number(patch.idleMin) || 30));
  for (const k of ['osNotifications', 'experimentalWatcher', 'usageEnabled']) if (k in patch) out[k] = !!patch[k];
  if ('hotkey' in patch) out.hotkey = String(patch.hotkey).slice(0, 64);
  if ('lang' in patch) out.lang = String(patch.lang).replace(/[^a-zA-Z-]/g, '').slice(0, 10) || 'auto';
  return out;
}
// game URL for quick mode
function quickUrl(gameUrl, src) {
  const u = new URL(gameUrl); u.searchParams.set('quick', '1'); u.searchParams.set('src', src || 'companion'); u.searchParams.set('shell', '1'); return u.href;
}
module.exports = { DEFAULTS, home, load, save, validate, quickUrl };
