// Loads the VS Code extension against a stub `vscode` module (no editor, no marketplace) and drives both commands.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), http = require('http'), Module = require('module'), { execFileSync } = require('child_process');
const { fakeHome } = require('./helpers');
const EXT = path.join(__dirname, '..', '..', 'vscode');

// never let a real config dir leak in: this test runs the installers in-process
for (const k of Object.keys(process.env)) if (/(_CONFIG_DIR|_HOME|^XDG_|^APPDATA$|^COPILOT|^GOOSE)/.test(k)) delete process.env[k];
const H = fakeHome('vscode'); process.env.HOME = H; process.env.NTT_HOME = path.join(H, '.ntt');
fs.mkdirSync(path.join(H, '.cursor'), { recursive: true });

const calls = { status: [], commands: {}, panels: [], docs: [], msgs: [] };
let quickPickAnswer = null;
const vscodeStub = {
  l10n: { t: (s, ...a) => s.replace(/\{(\d+)\}/g, (m, i) => a[i]) },
  StatusBarAlignment: { Right: 2 }, ViewColumn: { Beside: -2 },
  window: {
    createStatusBarItem: () => { const it = { show() { it.shown = true; }, hide() { it.shown = false; }, dispose() { } }; calls.status.push(it); return it; },
    createWebviewPanel: (id, title, col, opts) => { const p = { id, title, opts, webview: {}, reveal() { }, onDidDispose() { } }; calls.panels.push(p); return p; },
    showQuickPick: async items => { calls.lastItems = items; return quickPickAnswer(items); },
    showTextDocument: async () => { }, showWarningMessage: async (m, o, apply) => { calls.msgs.push(m); return apply; },
    showInformationMessage: m => calls.msgs.push(m), showErrorMessage: m => calls.msgs.push('ERR ' + m), setStatusBarMessage: m => calls.msgs.push(m),
  },
  commands: { registerCommand: (id, f) => { calls.commands[id] = f; return { dispose() { } }; } },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => ({ gameUrl: 'http://127.0.0.1:9771' })[k] ?? d }),
    onDidChangeConfiguration: () => ({ dispose() { } }),
    openTextDocument: async o => { calls.docs.push(o.content); return {}; },
  },
};
const load0 = Module._load;
Module._load = function (req, ...a) { return req === 'vscode' ? vscodeStub : load0.call(this, req, ...a); };

test('extension manifest is Marketplace/Open VSX shaped', () => {
  const pj = JSON.parse(fs.readFileSync(path.join(EXT, 'package.json'), 'utf8'));
  for (const k of ['name', 'displayName', 'publisher', 'version', 'engines', 'main', 'icon', 'license', 'repository']) assert.ok(pj[k], k);
  assert.ok(fs.existsSync(path.join(EXT, pj.icon)));
  const nls = JSON.parse(fs.readFileSync(path.join(EXT, 'package.nls.json'), 'utf8')), tr = JSON.parse(fs.readFileSync(path.join(EXT, 'package.nls.tr.json'), 'utf8'));
  for (const c of pj.contributes.commands) assert.ok(nls[c.title.slice(1, -1)] && tr[c.title.slice(1, -1)], c.command);
  execFileSync(process.execPath, [path.join(EXT, '..', 'scripts', 'sync.js'), '--check']); // bundled lib/ is up to date
});

test('activates: status bar button + two commands', () => {
  const ext = require(path.join(EXT, 'extension.js'));
  ext.activate({ subscriptions: [] });
  assert.strictEqual(calls.status[0].text, '🕵️ Play while AI works'); assert.ok(calls.status[0].shown);
  assert.strictEqual(calls.status[0].command, 'nineToThief.play');
  assert.deepStrictEqual(Object.keys(calls.commands).sort(), ['nineToThief.play', 'nineToThief.setup']);
});

test('play: companion window when the companion runs, else a webview with the game', async () => {
  // no companion -> webview
  assert.strictEqual(await calls.commands['nineToThief.play'](), 'panel');
  const html = calls.panels[0].webview.html;
  assert.match(html, /<iframe src="http:\/\/127\.0\.0\.1:9771\/\?quick=1&amp;src=vscode"/);
  assert.match(html, /frame-src http:\/\/127\.0\.0\.1:9771;/);
  // companion running -> POST /v1/open
  const got = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { got.push({ url: q.url, auth: q.headers.authorization, body: b }); r.writeHead(204); r.end(); }); });
  await new Promise(r => srv.listen(9772, '127.0.0.1', r));
  fs.mkdirSync(process.env.NTT_HOME, { recursive: true }); fs.writeFileSync(path.join(process.env.NTT_HOME, 'companion.json'), JSON.stringify({ port: 9772, token: 'k'.repeat(32) }));
  assert.strictEqual(await calls.commands['nineToThief.play'](), 'companion');
  srv.close(); fs.rmSync(path.join(process.env.NTT_HOME, 'companion.json'));
  assert.deepStrictEqual(got, [{ url: '/v1/open', auth: 'Bearer ' + 'k'.repeat(32), body: '{"src":"vscode"}' }]);
});

test('Set up AI integrations: same installers, diff shown, then applied (and removed when unticked)', async () => {
  quickPickAnswer = items => items.filter(i => i.id === 'cursor' || i.id === 'copilot');
  let r = await calls.commands['nineToThief.setup']();
  assert.deepStrictEqual(r.map(x => x.id).sort(), ['copilot', 'cursor']);
  assert.ok(calls.docs.some(d => d.includes('.cursor/hooks.json') && d.includes('+ ')), 'diff document shown');
  assert.ok(fs.readFileSync(path.join(H, '.cursor', 'hooks.json'), 'utf8').includes('ntt-notify'));
  assert.ok(fs.existsSync(path.join(H, '.copilot', 'hooks', 'ntt-notify.json')));
  assert.ok(calls.lastItems.find(i => i.id === 'cursor').description.includes('installed'));
  quickPickAnswer = items => items.filter(i => i.id === 'copilot'); // untick cursor
  r = await calls.commands['nineToThief.setup']();
  assert.deepStrictEqual(r, [{ id: 'cursor', changed: true }]);
  assert.ok(!fs.existsSync(path.join(H, '.cursor', 'hooks.json')));
});
