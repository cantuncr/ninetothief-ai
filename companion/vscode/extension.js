// Nine to Thief for VS Code, Cursor, Windsurf, Antigravity, Kiro, VSCodium (Open VSX + Marketplace; plain JS, no build).
// - Status bar "🕵️ Play while AI works": opens the game in the companion window (if running) or an editor tab.
// - "Set up AI integrations": the same installers as the companion app and the CLI (lib/adapters, synced from companion/).
// It does NOT detect the editor's built-in agent by itself: signals come from the hook files those installers write.
'use strict';
const vscode = require('vscode');
const fs = require('fs'), os = require('os'), path = require('path'), http = require('http');
const A = require('./lib/adapters');
const t = (s, ...a) => vscode.l10n.t(s, ...a);

function nttHome() { return process.env.NTT_HOME || path.join(os.homedir(), '.ntt'); }
// ask the companion app (127.0.0.1, token from ~/.ntt/companion.json) to open its window
function companionOpen() {
  let info; try { info = JSON.parse(fs.readFileSync(path.join(nttHome(), 'companion.json'), 'utf8')); } catch (e) { return Promise.resolve(false); }
  return new Promise(res => {
    const body = JSON.stringify({ src: 'vscode' });
    const req = http.request({ host: '127.0.0.1', port: info.port, path: '/v1/open', method: 'POST', timeout: 500,
      headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body), authorization: 'Bearer ' + info.token } },
    r => { r.resume(); res(r.statusCode === 204); });
    req.on('error', () => res(false)); req.on('timeout', () => { req.destroy(); res(false); });
    req.end(body);
  });
}
function gameUrl() {
  const u = new URL(vscode.workspace.getConfiguration('nineToThief').get('gameUrl') || 'https://ninetothief.onrender.com');
  u.searchParams.set('quick', '1'); u.searchParams.set('src', 'vscode'); return u;
}
let panel = null;
function openPanel() {
  if (panel) { panel.reveal(vscode.ViewColumn.Beside, true); return panel; }
  const u = gameUrl();
  panel = vscode.window.createWebviewPanel('nineToThief', 'Nine to Thief', { viewColumn: vscode.ViewColumn.Beside, preserveFocus: true }, { enableScripts: true, retainContextWhenHidden: true });
  // enableScripts: needed so the nested game iframe may run scripts; this page itself has no script-src in its CSP
  const esc = s => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  panel.webview.html = `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; frame-src ${esc(u.origin)}; style-src 'unsafe-inline'">
<style>html,body{margin:0;padding:0;height:100%;overflow:hidden;background:#000}iframe{border:0;width:100%;height:100vh;display:block}</style></head>
<body><iframe src="${esc(u.href)}" allow="autoplay; fullscreen; gamepad; pointer-lock"></iframe></body></html>`;
  panel.onDidDispose(() => { panel = null; });
  return panel;
}
async function play() {
  if (vscode.workspace.getConfiguration('nineToThief').get('preferCompanion', true) && await companionOpen()) {
    vscode.window.setStatusBarMessage(t('Opened in the Nine to Thief companion window.'), 3000); return 'companion';
  }
  openPanel(); return 'panel';
}

function which(bin) { for (const d of String(process.env.PATH || '').split(path.delimiter)) { const p = path.join(d, process.platform === 'win32' ? bin + '.exe' : bin); if (fs.existsSync(p)) return p; } return null; }
async function setup() {
  const ctx = A.context({});
  const items = A.list(ctx).map(x => ({
    id: x.id, label: x.name, picked: x.integrated, integrated: x.integrated,
    description: [x.detected ? t('installed') : t('not installed'), x.integrated ? t('connected') : null].filter(Boolean).join(' · '),
    detail: x.beta ? 'beta: ' + x.beta : undefined,
  })).sort((a, b) => (b.picked - a.picked) || (b.description.startsWith(t('installed')) - a.description.startsWith(t('installed'))));
  const pick = await vscode.window.showQuickPick(items, { canPickMany: true, title: 'Nine to Thief', placeHolder: t('Pick the AI tools to connect (unchecked = remove)') });
  if (!pick) return [];
  const want = new Set(pick.map(p => p.id)), results = [];
  const runtime = which('node') || process.execPath; // ntt-notify needs a Node runtime; the editor's own works too (ELECTRON_RUN_AS_NODE)
  for (const it of items) {
    const remove = it.integrated && !want.has(it.id), add = !it.integrated && want.has(it.id);
    if (!remove && !add) continue;
    const confirm = async p => {
      const doc = await vscode.workspace.openTextDocument({ language: 'diff', content: p.changes.map(c => `--- ${c.file}\n${c.diff}`).join('\n\n') + (p.notes ? `\n\n# ${p.notes}` : '') });
      await vscode.window.showTextDocument(doc, { preview: true, preserveFocus: true });
      const a = await vscode.window.showWarningMessage(remove ? t('Remove {0}?', it.label) : t('Connect {0}?', it.label), { modal: true, detail: t('These files change (a backup is written next to each one). The diff is open in the editor.') }, t('Apply'));
      return a === t('Apply');
    };
    try {
      const r = remove ? await A.uninstall(ctx, it.id, { confirm }) : await A.install(ctx, it.id, { confirm, runtime });
      results.push({ id: it.id, changed: r.changed });
      if (r.changed) vscode.window.showInformationMessage(t('{0}: done', it.label) + (r.notes ? ' — ' + r.notes : ''));
      else if (!r.cancelled) vscode.window.showInformationMessage(t('{0}: nothing to change', it.label));
    } catch (e) { results.push({ id: it.id, error: e.message }); vscode.window.showErrorMessage(t('{0}: {1}', it.label, e.message)); }
  }
  return results;
}

function activate(context) {
  const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
  item.text = t('🕵️ Play while AI works');
  item.tooltip = t('Play Nine to Thief while your AI agent works. Signals come from the hooks set up with "Set up AI integrations".');
  item.command = 'nineToThief.play';
  const show = () => vscode.workspace.getConfiguration('nineToThief').get('showStatusBar', true) ? item.show() : item.hide();
  show();
  context.subscriptions.push(item,
    vscode.commands.registerCommand('nineToThief.play', play),
    vscode.commands.registerCommand('nineToThief.setup', setup),
    vscode.workspace.onDidChangeConfiguration(e => { if (e.affectsConfiguration('nineToThief.showStatusBar')) show(); }));
  return { play, setup };
}
function deactivate() { }
module.exports = { activate, deactivate };
