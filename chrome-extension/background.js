// Nine to Thief service worker: only the keyboard shortcut and the toolbar "Play now" live here.
// No permissions are used: a message goes to the current tab (the content script answers on AI chat sites);
// anywhere else the game opens in a small popup window.
importScripts('sites.js');
const GAME = () => { const u = new URL(globalThis.MESAI_SITES.gameUrl); u.searchParams.set('src', 'ext'); return u.href; };
function openWindow() { chrome.windows.create({ url: GAME(), type: 'popup', width: 600, height: 440, focused: true }); }
async function openHere() {
  try {
    const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    if (tab && tab.id != null) {
      const ok = await chrome.tabs.sendMessage(tab.id, { type: 'ntt:open' }).catch(() => null);
      if (ok && ok.ok) return;
    }
  } catch (e) { }
  openWindow();
}
chrome.commands.onCommand.addListener(c => { if (c === 'open-game') openHere(); });
chrome.runtime.onMessage.addListener((m, _s, reply) => {
  if (m && m.type === 'ntt:play') { openHere().then(() => reply({ ok: true })); return true; }
  if (m && m.type === 'ntt:window') { openWindow(); reply({ ok: true }); }
});
chrome.runtime.onInstalled.addListener(d => { if (d.reason === 'install') chrome.runtime.openOptionsPage(); });
