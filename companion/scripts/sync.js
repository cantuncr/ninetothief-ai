#!/usr/bin/env node
// Copies the single source of truth (companion/notify + companion/adapters) into the places that ship separately:
//   claude-plugin/plugins/ninetothief/scripts/  (the Claude Code plugin repo must be self-contained)
//   vscode/lib/                                 (VS Code extension package)
//   ../tools/cli/lib/                           (npm package `ninetothief`)
// Run: node scripts/sync.js   (also runs as `prepack` in vscode/ and tools/cli/). `--check` exits 1 if a copy is stale.
'use strict';
const fs = require('fs'), path = require('path');
const APP = path.join(__dirname, '..'), check = process.argv.includes('--check');
const NOTIFY = ['ntt-notify.js', 'ntt-notify', 'ntt-notify.cmd'];
const ADAPTERS = fs.readdirSync(path.join(APP, 'adapters')).filter(f => f.endsWith('.js'));
const jobs = [
  [path.join(APP, 'notify'), path.join(APP, 'claude-plugin', 'plugins', 'ninetothief', 'scripts'), NOTIFY],
  [path.join(APP, 'notify'), path.join(APP, 'vscode', 'lib', 'notify'), NOTIFY],
  [path.join(APP, 'adapters'), path.join(APP, 'vscode', 'lib', 'adapters'), ADAPTERS],
  [path.join(APP, 'notify'), path.join(APP, '..', 'tools', 'cli', 'lib', 'notify'), NOTIFY],
  [path.join(APP, 'adapters'), path.join(APP, '..', 'tools', 'cli', 'lib', 'adapters'), ADAPTERS],
];
let stale = 0;
for (const [from, to, files] of jobs) {
  if (!check) fs.mkdirSync(to, { recursive: true });
  for (const f of files) {
    const a = fs.readFileSync(path.join(from, f)), dst = path.join(to, f);
    let b = null; try { b = fs.readFileSync(dst); } catch (e) { }
    if (b && a.equals(b)) continue;
    if (check) { console.error('stale: ' + path.relative(APP, dst)); stale++; continue; }
    fs.writeFileSync(dst, a); fs.chmodSync(dst, fs.statSync(path.join(from, f)).mode & 0o777);
    console.log('synced ' + path.relative(path.join(APP, '..'), dst));
  }
}
process.exit(stale ? 1 : 0);
