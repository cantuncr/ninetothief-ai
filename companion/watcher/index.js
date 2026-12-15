// EXPERIMENTAL desktop chat app watcher (off by default). See DESIGN.md.
// Runs one long-lived helper (macOS: osascript JXA using System Events / Accessibility; Windows: PowerShell + UI
// Automation) that prints "<app> 1|0" whenever a Stop/generating button appears or disappears. We only look for the
// *presence* of that button by its accessible name; no text of the conversation is read.
'use strict';
const { spawn } = require('child_process'), path = require('path'), readline = require('readline');

const APPS = { Claude: 'claude-desktop', ChatGPT: 'chatgpt-desktop', Perplexity: 'perplexity-desktop' };
let child = null;
const HERE = __dirname.replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'); // packaged app: scripts live outside the asar

function start(onEvent, { log = () => { } } = {}) {
  if (child) return true;
  let cmd, args;
  if (process.platform === 'darwin') { cmd = 'osascript'; args = ['-l', 'JavaScript', path.join(HERE, 'mac-ax.js')]; }
  else if (process.platform === 'win32') { cmd = 'powershell.exe'; args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'win-uia.ps1')]; }
  else { log('unsupported platform'); return false; }
  child = spawn(cmd, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
  const state = {};
  readline.createInterface({ input: child.stdout }).on('line', line => {
    const m = /^(\w+) ([01])$/.exec(line.trim()); if (!m || !APPS[m[1]]) return;
    const on = m[2] === '1'; if (!!state[m[1]] === on) return; state[m[1]] = on;
    onEvent({ tool: APPS[m[1]], event: on ? 'start' : 'stop', session: null });
  });
  child.stderr.on('data', d => log(String(d).slice(0, 300)));
  child.on('exit', code => { log('watcher exited ' + code); child = null; });
  return true;
}
function stop() { if (child) { try { child.kill(); } catch (e) { } child = null; } }
module.exports = { start, stop, APPS };
