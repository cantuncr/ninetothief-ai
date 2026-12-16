// Nine to Thief companion: tray / menu-bar app that opens a small game window while your AI tools work.
// Signals arrive from ntt-notify (hooks) on 127.0.0.1; see README.md and PRIVACY.md.
'use strict';
const { app, BrowserWindow, Tray, Menu, nativeImage, globalShortcut, Notification, ipcMain, screen, dialog } = require('electron');
const fs = require('fs'), path = require('path');
const config = require('./core/config');
const { Sessions } = require('./core/sessions');
const { startListener } = require('./core/listener');
const I18N = require('./core/i18n');
const A = require('./adapters');
const { Stats } = require('./core/stats');
const { Worker } = require('worker_threads');
const watcher = require('./watcher');

const env = process.env;
const TEST = !!env.NTT_TEST;               // test mode: no login item, no OS notifications, hidden window, report log
const HOME = config.home(env);
fs.mkdirSync(HOME, { recursive: true });
if (env.NTT_ELECTRON_DATA) app.setPath('userData', env.NTT_ELECTRON_DATA);
const LOG = path.join(HOME, 'events.log');  // only {at, tool, event, session}
const testLog = env.NTT_TEST_LOG || null;
const report = (type, data) => { if (testLog) fs.appendFileSync(testLog, JSON.stringify(Object.assign({ type, at: Date.now() }, data || {})) + '\n'); };

if (!app.requestSingleInstanceLock()) { app.quit(); }

const FIRST_RUN = !fs.existsSync(path.join(config.home(env), 'settings.json'));
let S = config.load(env), t = I18N.make('en'), tray = null, gameWin = null, settingsWin = null, listener = null, sessions = null;
let attention = false, gameReady = false; const pending = [];
let stats = null, panelWin = null, usageCache = null, usageAt = 0, usageBusy = false, usageWorker = null, lastDone = null; // lastDone: {tool, ms, at}
const toolName = id => { if (id === 'manual') return t('tool.manual'); const x = A.TOOLS.find(x => x.id === id); return x ? x.name.replace(/ \(.*\)$/, '') : id; };
const saveSettings = () => config.save(S, env);
const paused = () => S.pausedUntil > Date.now();
const actx = () => A.context({ env });

// ---------------------------------------------------------------- game window
function defaultBounds() {
  const wa = screen.getPrimaryDisplay().workArea, w = 520, h = 340;
  return { width: w, height: h, x: wa.x + wa.width - w - 16, y: wa.y + wa.height - h - 16 };
}
function boundsOk(b) { return b && screen.getAllDisplays().some(d => { const a = d.workArea; return b.x >= a.x - 50 && b.y >= a.y - 50 && b.x < a.x + a.width - 50 && b.y < a.y + a.height - 50; }); }
function openGame(src, { focus = false } = {}) {
  const url = config.quickUrl(S.gameUrl, src);
  if (gameWin && !gameWin.isDestroyed()) {
    if (!gameWin.isVisible() && !TEST) gameWin.showInactive();
    return gameWin;
  }
  const b = boundsOk(S.window) ? S.window : defaultBounds();
  gameReady = false;
  gameWin = new BrowserWindow(Object.assign({}, b, {
    minWidth: 360, minHeight: 240, frame: false, alwaysOnTop: true, resizable: true, show: false, skipTaskbar: false,
    title: t('app.name'), backgroundColor: '#000000',
    webPreferences: { preload: path.join(__dirname, 'ui', 'game-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, backgroundThrottling: false },
  }));
  gameWin.setAlwaysOnTop(true, 'floating');
  gameWin.loadFile(path.join(__dirname, 'ui', 'game.html'));
  gameWin.once('ready-to-show', () => { if (!TEST) focus ? gameWin.show() : gameWin.showInactive(); }); // never steal focus from the editor unless asked
  let saveT = 0; const remember = () => { clearTimeout(saveT); saveT = setTimeout(() => { if (gameWin && !gameWin.isDestroyed()) { S.window = gameWin.getBounds(); saveSettings(); } }, 400); };
  gameWin.on('moved', remember); gameWin.on('resized', remember);
  gameWin.on('focus', () => { clearAttention(); clearTimeout(hideT); if (stats) stats.playStart(); });
  gameWin.on('blur', () => { if (stats) stats.playStop(); });
  gameWin.on('hide', () => { if (stats) stats.playStop(); });
  if (stats) stats.opened();
  gameWin.on('closed', () => { if (stats) stats.playStop(); gameWin = null; gameReady = false; refreshTray(); report('window-closed'); });
  gameWin.__url = url;
  report('window-open', { url, bounds: b });
  refreshTray();
  return gameWin;
}
function toGame(msg) {
  if (!gameWin || gameWin.isDestroyed()) return;
  if (!gameReady) return pending.push(msg);
  gameWin.webContents.send('ntt:game', msg);
}
ipcMain.on('ntt:game-ui', (e, what) => {
  if (!gameWin || e.sender !== gameWin.webContents) return;
  if (what === 'ready') {
    gameReady = true;
    gameWin.webContents.send('ntt:game', { type: 'init', url: gameWin.__url, lang: t.lang, t: { min: t('win.min'), close: t('win.close') } });
    gameWin.webContents.send('ntt:game', { type: 'status', text: statusText() });
    while (pending.length) gameWin.webContents.send('ntt:game', pending.shift());
  } else if (what === 'minimize') gameWin.minimize();
  else if (what === 'close') gameWin.close();
});
ipcMain.on('ntt:game-report', (e, r) => { if (r && typeof r.type === 'string') report('game:' + r.type, { data: r.data }); });
function toggleGame() {
  if (gameWin && !gameWin.isDestroyed() && gameWin.isVisible() && !gameWin.isMinimized()) { gameWin.hide(); return; }
  if (gameWin && !gameWin.isDestroyed()) { gameWin.show(); gameWin.focus(); return; }
  openGame('manual', { focus: true });
}

// ---------------------------------------------------------------- session events -> UI
function statusText() {
  if (paused()) return t('status.paused', { time: new Date(S.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) });
  const act = sessions ? sessions.active() : [];
  if (!act.length) return t('status.idle');
  return t('status.working', { tools: [...new Set(act.map(s => toolName(s.tool)))].join(', ') });
}
function notify(title, body) {
  report('os-notification', { title });
  if (TEST || !S.osNotifications || !Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false }); n.on('click', () => { if (gameWin) { gameWin.show(); gameWin.focus(); } }); n.show();
}
function setAttention(on) {
  attention = on;
  updateTrayIcon(); pushPanel();
  if (on && gameWin && !gameWin.isDestroyed() && !gameWin.isFocused()) gameWin.flashFrame(true);
}
// after the AI is done: tuck the window away unless the player is in it (focused) or another session is still working
let hideT = 0;
function scheduleHide() {
  clearTimeout(hideT); if (!(S.autoHideSec > 0)) return;
  hideT = setTimeout(() => {
    if (!gameWin || gameWin.isDestroyed() || !gameWin.isVisible()) return;
    if (gameWin.isFocused() || (sessions && sessions.active().length)) return;
    gameWin.hide(); report('window-autohide'); refreshTray();
  }, S.autoHideSec * 1000);
}
function clearAttention() { if (attention) setAttention(false); if (gameWin && !gameWin.isDestroyed()) gameWin.flashFrame(false); }

function onSessionEvent(type, s) {
  const name = toolName(s.tool);
  if (type === 'open') {
    clearTimeout(hideT); openGame(s.tool);
    toGame({ type: 'game', payload: { type: 'mesai:generating', src: s.tool } });
  } else if (type === 'start' || type === 'resume') {
    if (gameWin) toGame({ type: 'game', payload: { type: 'mesai:generating', src: s.tool } });
  } else if (type === 'stop') {
    if (s.untracked) return;
    if (stats && s.duration) stats.task(s.duration);
    lastDone = { tool: s.tool, ms: s.duration || 0, at: Date.now() };
    const shown = gameWin && !gameWin.isDestroyed();
    if (!shown && !s.opened) return;             // short task: the game never opened, nothing to say
    if (shown) {
      toGame({ type: 'game', payload: { type: 'mesai:answer-ready', src: s.tool, ok: true } });
      toGame({ type: 'banner', text: t('banner.done', { tool: name }), cls: 'ok' });
    }
    setAttention(true);
    notify(t('notif.done.title', { tool: name }), t('notif.done.body'));
    if (shown) scheduleHide();
  } else if (type === 'wait') {
    if (gameWin) toGame({ type: 'banner', text: t('banner.wait', { tool: name }), cls: 'wait' }); // the match keeps going
    setAttention(true);
    notify(t('notif.wait.title', { tool: name }), t('notif.wait.body'));
  } else if (type === 'idle') {
    report('idle', { tool: s.tool });
  }
  if (gameWin) toGame({ type: 'status', text: statusText() });
  refreshTray();
}

// ---------------------------------------------------------------- tray
// tray icon: a deadpan office head (template PNGs in ui/tray, follow the menu bar's light/dark look)
//   idle: eyes ahead · working: sneaky side glances + elapsed time next to it · done: ✓ badge · needs you: ! badge
const trayImgs = {};
function icon(state = 'idle', frame = 0) {
  const n = state === 'working' ? 'trayWork' + (frame % 6) : state === 'done' ? 'trayDone' : state === 'wait' ? 'trayWait' : 'trayIdle';
  if (!trayImgs[n]) { trayImgs[n] = nativeImage.createFromPath(path.join(__dirname, 'ui', 'tray', n + 'Template.png')); if (process.platform === 'darwin') trayImgs[n].setTemplateImage(true); }
  return trayImgs[n];
}
let iconT = 0, iconF = 0, iconState = '';
function updateTrayIcon() {
  if (!tray) return;
  const act = sessions ? sessions.active() : [];
  const state = act.some(s => s.state === 'waiting') ? 'wait' : act.length ? 'working' : attention ? 'done' : 'idle';
  const since = act.length ? Math.min(...act.map(s => s.since)) : 0;
  const title = () => process.platform === 'darwin' ? (state === 'working' ? ' ' + clockText(Date.now() - since) : '') : null;
  if (state !== iconState) {
    iconState = state; clearInterval(iconT); iconF = 0;
    tray.setImage(icon(state));
    if (state === 'working') iconT = setInterval(() => { iconF++; tray.setImage(icon('working', iconF)); if (iconF % 2 === 0) { const tt = title(); if (tt != null) tray.setTitle(tt, { fontType: 'monospacedDigit' }); } }, 500);
  }
  const tt = title(); if (tt != null) tray.setTitle(tt, { fontType: 'monospacedDigit' });
}
const clockText = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };

// ---------------------------------------------------------------- menu-bar panel
const prettyKey = a => process.platform !== 'darwin' ? String(a || '').replace(/CommandOrControl/g, 'Ctrl') : String(a || '').split('+').map(k => ({ Alt: '⌥', Option: '⌥', CommandOrControl: '⌘', Command: '⌘', Control: '⌃', Ctrl: '⌃', Shift: '⇧' }[k] || k)).join('');
function panelState() {
  const act = sessions ? sessions.active() : [];
  const busy = act.length > 0;
  return {
    t: t.all(), lang: t.lang, version: app.getVersion(), hotkey: prettyKey(S.hotkey), usageEnabled: !!S.usageEnabled, usage: S.usageEnabled ? usageCache : null,
    stats: stats ? stats.summary() : null,
    status: { busy, tools: [...new Set(act.map(s => toolName(s.tool)))].join(', '), since: busy ? Math.min(...act.map(s => s.since)) : 0,
      done: !busy && lastDone && Date.now() - lastDone.at < 3600e3 ? t('banner.done', { tool: toolName(lastDone.tool) }).replace(/^✅\s*/, '') : '',
      lastMs: !busy && lastDone && Date.now() - lastDone.at < 3600e3 ? lastDone.ms : 0,
      paused: paused(), pausedUntil: paused() ? new Date(S.pausedUntil).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '' },
  };
}
function pushPanel() { if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) panelWin.webContents.send('ntt:panel-state', panelState()); }
function refreshUsage(force) {
  if (!S.usageEnabled || usageBusy || (!force && Date.now() - usageAt < 60000)) return;
  usageBusy = true;
  if (!usageWorker) { usageWorker = new Worker(path.join(__dirname, 'core', 'usage-worker.js')); usageWorker.unref(); usageWorker.on('error', () => { usageWorker = null; usageBusy = false; }); }
  usageWorker.once('message', m => { usageBusy = false; usageAt = Date.now(); if (m.ok) usageCache = m.ok; pushPanel(); });
  usageWorker.postMessage({ id: 1, home: require('os').homedir(), env: { CLAUDE_CONFIG_DIR: env.CLAUDE_CONFIG_DIR || '', CODEX_HOME: env.CODEX_HOME || '' } });
}
function placePanel() {
  const tb = tray.getBounds(), [w, h] = panelWin.getSize(), wa = screen.getDisplayNearestPoint({ x: tb.x, y: tb.y }).workArea;
  let x = Math.round(tb.x + tb.width / 2 - w / 2), y = process.platform === 'darwin' ? tb.y + tb.height + 2 : tb.y - h - 4;
  x = Math.max(wa.x + 6, Math.min(x, wa.x + wa.width - w - 6)); y = Math.max(wa.y, Math.min(y, wa.y + wa.height - h));
  panelWin.setPosition(x, y);
}
let panelHiddenAt = 0;
function togglePanel() {
  if (Date.now() - panelHiddenAt < 300) return; // the click that blurred it: keep it closed
  if (panelWin && !panelWin.isDestroyed() && panelWin.isVisible()) { panelWin.hide(); return; }
  if (!panelWin || panelWin.isDestroyed()) {
    panelWin = new BrowserWindow({ width: 372, height: 560, show: false, frame: false, transparent: true, resizable: false, movable: false, minimizable: false, maximizable: false,
      fullscreenable: false, skipTaskbar: true, alwaysOnTop: true, hasShadow: false,
      webPreferences: { preload: path.join(__dirname, 'ui', 'panel-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
    panelWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    panelWin.loadFile(path.join(__dirname, 'ui', 'panel.html'));
    panelWin.on('blur', () => { if (panelWin && !panelWin.webContents.isDevToolsOpened()) { panelWin.hide(); panelHiddenAt = Date.now(); } });
    panelWin.once('ready-to-show', () => { placePanel(); panelWin.show(); pushPanel(); });
  } else { placePanel(); panelWin.show(); pushPanel(); }
  clearAttention(); refreshUsage(false);
}
ipcMain.on('ntt:panel', (e, name, arg) => {
  if (!panelWin || e.sender !== panelWin.webContents) return;
  if (name === 'hello') pushPanel();
  else if (name === 'size') { const h = Math.max(200, Math.min(900, Math.round(+arg || 0))); const [w] = panelWin.getSize(); if (h) { panelWin.setSize(w, h); placePanel(); } }
  else if (name === 'play') { panelWin.hide(); toggleGame(); }
  else if (name === 'pause') { S.pausedUntil = Date.now() + 3600e3; saveSettings(); refreshTray(); }
  else if (name === 'resume') { S.pausedUntil = 0; saveSettings(); refreshTray(); }
  else if (name === 'settings') { panelWin.hide(); openSettings(); }
  else if (name === 'quit') app.quit();
  else if (name === 'usage') { S.usageEnabled = !!arg; saveSettings(); usageCache = null; pushPanel(); refreshUsage(true); }
});

function ago(ts) {
  if (!ts) return null; const m = Math.round((Date.now() - ts) / 60000);
  return m < 1 ? t('ago.now') : m < 60 ? t('ago.min', { n: m }) : m < 1440 ? t('ago.h', { n: Math.round(m / 60) }) : t('ago.d', { n: Math.round(m / 1440) });
}
function integrations() {
  const last = sessions ? sessions.lastByTool : {};
  return A.list(actx()).map(x => Object.assign(x, { lastAgo: last[x.id] ? ago(last[x.id].at) : null }));
}
let trayMenu = null;
function refreshTray() {
  if (!tray) return;
  const ints = integrations();
  const menu = Menu.buildFromTemplate([
    { label: statusText(), enabled: false },
    { type: 'separator' },
    { label: gameWin && gameWin.isVisible() ? t('tray.hide') : t('tray.open'), accelerator: S.hotkey, click: toggleGame },
    paused() ? { label: t('tray.resume'), click: () => { S.pausedUntil = 0; saveSettings(); refreshTray(); } }
      : { label: t('tray.pause'), click: () => { S.pausedUntil = Date.now() + 3600e3; saveSettings(); refreshTray(); } },
    { label: t('tray.integrations'), submenu: ints.map(x => ({
      label: `${x.name}${x.beta ? ' (' + t('int.beta') + ')' : ''} — ${x.integrated ? t('int.on') : t('int.off')} · ${x.detected ? t('int.detected') : t('int.missing')} · ${x.lastAgo ? t('int.last', { ago: x.lastAgo }) : t('int.never')}`,
      type: 'checkbox', checked: x.integrated, toolTip: x.beta || '', click: () => toggleIntegration(x),
    })) },
    { label: t('tray.watcher'), type: 'checkbox', checked: !!S.experimentalWatcher, click: m => { S.experimentalWatcher = m.checked; saveSettings(); applyWatcher(); } },
    { type: 'separator' },
    { label: t('tray.settings'), click: openSettings },
    { label: t('tray.login'), type: 'checkbox', checked: loginOn(), click: m => setLogin(m.checked) },
    { type: 'separator' },
    { label: t('tray.quit'), role: 'quit' },
  ]);
  trayMenu = menu;
  updateTrayIcon(); pushPanel();
  tray.setToolTip(`${t('app.name')} — ${t('app.tagline')}\n${statusText()}`);
}
async function toggleIntegration(x) {
  const ctx = actx(), remove = x.integrated;
  const confirm = async p => {
    const r = await dialog.showMessageBox({ type: 'question', buttons: [t('int.apply'), t('int.cancel')], defaultId: 1, cancelId: 1,
      message: t(remove ? 'int.confirm.uninstall' : 'int.confirm.install', { tool: x.name }),
      detail: t('int.confirm.detail') + '\n\n' + p.changes.map(c => c.file + '\n' + c.diff).join('\n\n').slice(0, 6000) + (p.notes ? '\n\n' + p.notes : '') });
    return r.response === 0;
  };
  try {
    const r = remove ? await A.uninstall(ctx, x.id, { confirm }) : await A.install(ctx, x.id, { confirm });
    if (r.notes) dialog.showMessageBox({ type: 'info', message: t('int.done', { tool: x.name }), detail: r.notes });
  } catch (e) { dialog.showMessageBox({ type: 'warning', message: t('int.error', { tool: x.name, msg: e.message }) }); }
  refreshTray();
}
const loginOn = () => { try { return app.getLoginItemSettings().openAtLogin; } catch (e) { return false; } };
function setLogin(on) { if (!TEST) app.setLoginItemSettings({ openAtLogin: !!on, openAsHidden: true }); refreshTray(); }

// ---------------------------------------------------------------- settings window
function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) { settingsWin.show(); settingsWin.focus(); return; }
  settingsWin = new BrowserWindow({ width: 680, height: 720, minWidth: 560, minHeight: 520, backgroundColor: '#fbf3df', title: t('set.title'), show: !TEST,
    webPreferences: { preload: path.join(__dirname, 'ui', 'settings-preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true } });
  settingsWin.setMenuBarVisibility(false);
  settingsWin.loadFile(path.join(__dirname, 'ui', 'settings.html'));
  settingsWin.on('closed', () => { settingsWin = null; });
  if (TEST && env.NTT_TEST_SHOT) settingsWin.webContents.once('did-finish-load', () => setTimeout(() => shot(settingsWin, env.NTT_TEST_SHOT), 800));
}
ipcMain.handle('ntt:settings', async (e, name, a, b) => {
  if (!settingsWin || e.sender !== settingsWin.webContents) return { error: 'denied' };
  const ctx = actx();
  try {
    if (name === 'get') return { settings: S, t: t.all(), login: loginOn(), integrations: integrations(), port: listener && listener.port, tokenFile: listener && listener.file,
      languages: I18N.languages().map(l => [l, I18N.make(l)('_lang')]) };
    if (name === 'save') {
      const login = a.login; const v = config.validate(a); Object.assign(S, v); saveSettings();
      if (login !== undefined && login !== loginOn()) setLogin(login);
      applySettings(); return { ok: true };
    }
    const strip = p => ({ changes: p.changes.map(c => ({ file: c.file, diff: c.diff })), notes: p.notes || null });
    if (name === 'plan') return strip(b ? A.unplan(ctx, a) : A.plan(ctx, a));
    if (name === 'apply') { const r = b ? await A.uninstall(ctx, a) : await A.install(ctx, a); refreshTray(); return { ok: true, notes: r.notes || null }; }
  } catch (err) { return { error: err.message }; }
  return { error: 'unknown call' };
});

// ---------------------------------------------------------------- settings -> runtime
function applySettings() {
  t = I18N.make(I18N.pick(S.lang, app.getLocale()));
  if (sessions) { sessions.set('debounceMs', Math.max(0, S.debounceSec) * 1000); sessions.set('idleMs', Math.max(1, S.idleMin) * 60000); }
  globalShortcut.unregisterAll();
  try { if (S.hotkey && !globalShortcut.register(S.hotkey, toggleGame)) report('hotkey-failed', { hotkey: S.hotkey }); } catch (e) { report('hotkey-failed', { hotkey: S.hotkey }); }
  applyWatcher();
  refreshTray();
}
function applyWatcher() {
  if (S.experimentalWatcher) watcher.start(ev => sessions.handle(ev), { log: m => report('watcher', { m }) }); else watcher.stop();
}

function shot(win, file) { // test hook: screenshot a (hidden) window
  win.webContents.capturePage().then(img => { fs.writeFileSync(file, img.toPNG()); report('shot', { file }); }).catch(e => report('shot-failed', { m: e.message }));
}

// ---------------------------------------------------------------- boot
// `--ntt-event <tool> <start|stop|wait>`: ntt-notify started us because we were not running; replay that event
function argvEvent(argv) { const i = argv.indexOf('--ntt-event'); if (i < 0) return false; const tool = String(argv[i + 1] || ''), event = String(argv[i + 2] || ''); if (/^[a-z0-9][a-z0-9-]{0,31}$/.test(tool) && ['start', 'stop', 'wait'].includes(event) && sessions) sessions.handle({ tool, event }); return true; }
app.on('second-instance', (e, argv) => { if (!argvEvent(argv)) toggleGame(); });
app.on('window-all-closed', e => { /* tray app: keep running */ });
app.whenReady().then(async () => {
  if (process.platform === 'darwin' && app.dock) app.dock.hide();
  t = I18N.make(I18N.pick(S.lang, app.getLocale()));
  sessions = new Sessions({ debounceMs: S.debounceSec * 1000, idleMs: S.idleMin * 60000, isPaused: paused });
  for (const ev of ['open', 'start', 'resume', 'stop', 'wait', 'idle', 'suppressed']) sessions.on(ev, s => { report('session:' + ev, s); onSessionEvent(ev, s); });
  const port = Number(env.NTT_PORT || 39591);
  // where this app lives, so ntt-notify can start it (instead of a browser window) when it is not running
  const appPath = !app.isPackaged ? null : process.platform === 'darwin' ? path.resolve(process.execPath, '..', '..', '..') : process.execPath;
  listener = await startListener({ home: HOME, port, app: appPath, handlers: {
    onEvent: ev => sessions.handle(ev),
    onOpen: ({ src }) => { if (TEST && src === 'testshot') { if (gameWin && env.NTT_TEST_SHOT) shot(gameWin, env.NTT_TEST_SHOT.replace(/\.png$/, '-game.png')); return; } openGame(src || 'manual', { focus: true }); },
    getState: () => ({ sessions: sessions.active(), paused: paused(), window: gameWin && !gameWin.isDestroyed() ? { url: gameWin.__url, visible: gameWin.isVisible(), bounds: gameWin.getBounds() } : null, lastByTool: sessions.lastByTool }),
  }, log: line => { try { fs.appendFileSync(LOG, line + '\n'); } catch (e) { } } });
  report('listening', { port: listener.port });
  stats = Stats(HOME);
  tray = new Tray(icon('idle'));
  tray.on('click', () => togglePanel());
  tray.on('right-click', () => { if (trayMenu) tray.popUpContextMenu(trayMenu); });
  setInterval(pushPanel, 15000).unref();
  applySettings();
  if (FIRST_RUN && app.isPackaged && !TEST) { setLogin(true); saveSettings(); } // a tray helper is only useful if it is running
  argvEvent(process.argv);
  if (env.NTT_OPEN_SETTINGS) openSettings();
});
app.on('will-quit', () => { if (stats) stats.flush(); globalShortcut.unregisterAll(); watcher.stop(); if (sessions) sessions.dispose(); });
