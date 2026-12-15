// Nine to Thief extension content script. Privacy: it only checks whether the site's "stop generating" element EXISTS
// (selectors in sites.js). It never reads messages, prompts or any page text, and sends nothing anywhere.
(() => {
  'use strict';
  const CFG = globalThis.MESAI_SITES; if (!CFG || globalThis.__mesaiWait) return; globalThis.__mesaiWait = true;
  const host = location.hostname;
  const site = CFG.sites.find(s => s.hosts.some(h => h === host || (h.startsWith('*') && host.endsWith(h.slice(1)))));
  if (!site) return;
  const msg = (k, fb) => { try { return (chrome.i18n && chrome.i18n.getMessage(k)) || fb; } catch (e) { return fb; } };
  const sel = site.generating.join(',');
  const gameUrl = new URL(CFG.gameUrl); gameUrl.searchParams.set('src', site.id);
  const gameOrigin = gameUrl.origin === 'null' ? '*' : gameUrl.origin;

  // ---------------------------------------------------------------- UI (shadow DOM: the site's CSS can't touch it)
  const rootEl = document.createElement('div'); rootEl.id = 'mesai-wait-root';
  const sh = rootEl.attachShadow({ mode: 'closed' });
  sh.innerHTML = `<style>
    :host { all: initial; }
    .btn { position: fixed; right: 18px; bottom: 86px; z-index: 2147483646; display: flex; align-items: center; gap: 10px; background: #e2321f; color: #fff;
      font: 800 14px/1.2 system-ui, -apple-system, Segoe UI, sans-serif; padding: 10px 14px 10px 12px; border: 0; cursor: pointer; box-shadow: 4px 5px 0 rgba(0,0,0,.45);
      transform: rotate(-1.5deg); transition: transform .15s, opacity .25s; }
    .btn:hover { transform: rotate(0) scale(1.04); } .btn small { display: block; font-weight: 600; font-size: 11px; opacity: .85; }
    .btn .x { margin-left: 4px; opacity: .7; font-size: 15px; padding: 0 2px; } .btn .x:hover { opacity: 1; }
    .btn.hidden, .panel.hidden { display: none; }
    .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 480px; height: 352px; min-width: 320px; min-height: 240px; max-width: 96vw; max-height: 90vh;
      background: #14161b; box-shadow: 6px 7px 0 rgba(0,0,0,.5), 0 10px 40px rgba(0,0,0,.35); display: flex; flex-direction: column; resize: both; overflow: hidden; direction: rtl; }
    .panel > * { direction: ltr; }
    .panel.big { width: 860px; height: 560px; }
    .bar { display: flex; align-items: center; gap: 6px; padding: 4px 6px 4px 10px; background: #f4ead6; color: #2b2018; font: 800 12px system-ui, sans-serif; cursor: default; }
    .bar b { flex: 1; } .bar button { all: unset; cursor: pointer; padding: 2px 7px; font: 800 13px system-ui, sans-serif; color: #2b2018; }
    .bar button:hover { background: rgba(0,0,0,.08); }
    .ready { display: none; background: #3fbf63; color: #08260f; padding: 1px 8px; font-weight: 900; } .ready.on { display: inline-block; }
    iframe { flex: 1; border: 0; width: 100%; background: #000; }
  </style>
  <button class="btn hidden" part="btn"><span>🎮</span><span><span class="t"></span><small class="s"></small></span><span class="x" role="button">×</span></button>
  <div class="panel hidden"><div class="bar"><b class="title"></b><span class="ready"></span><button class="pop">⧉</button><button class="size">⤢</button><button class="close">×</button></div></div>`;
  const $ = s => sh.querySelector(s);
  const btn = $('.btn'), panel = $('.panel'), readyEl = $('.ready');
  $('.t').textContent = msg('play', 'Play while you wait'); $('.s').textContent = msg('playSub', '90-second rounds');
  $('.x').title = msg('hide', 'Hide for this tab'); $('.title').textContent = msg('panelTitle', 'Nine to Thief · Quick Shift');
  $('.pop').title = msg('popOut', 'Pop out'); $('.size').title = msg('bigger', 'Bigger / smaller'); $('.close').title = msg('close', 'Close');
  readyEl.textContent = '✅ ' + msg('ready', 'Answer ready');
  (document.body || document.documentElement).appendChild(rootEl);

  let frame = null, popup = null, muted = false;
  function send(m) { // to the game: through the panel page (extension origin) and/or the popped-out window
    try { if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, '*'); } catch (e) { }
    try { if (popup && !popup.closed) popup.postMessage(m, gameOrigin); } catch (e) { }
  }
  function openPanel() {
    btn.classList.add('hidden');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.allow = 'autoplay; fullscreen; gamepad; pointer-lock';
      frame.src = chrome.runtime.getURL('panel.html') + '#' + encodeURIComponent(gameUrl.href);
      panel.appendChild(frame);
    }
    panel.classList.remove('hidden');
    if (generating) setTimeout(() => send({ type: 'mesai:generating', src: site.id }), 1500);
  }
  btn.onclick = e => { if (e.target.classList.contains('x')) { muted = true; btn.classList.add('hidden'); return; } openPanel(); };
  $('.close').onclick = () => { panel.classList.add('hidden'); if (frame) { frame.remove(); frame = null; } readyEl.classList.remove('on'); };
  $('.size').onclick = () => panel.classList.toggle('big');
  $('.pop').onclick = () => {
    popup = window.open(gameUrl.href, 'mesai-wait', 'popup,width=560,height=400');
    $('.close').onclick();
  };

  // ---------------------------------------------------------------- detection: presence of the Stop button only
  let generating = false, since = 0, goneSince = 0, shown = false;
  const present = () => { const el = document.querySelector(sel); return !!(el && el.getClientRects().length); };
  function tick() {
    const now = Date.now(), p = present();
    if (p) {
      goneSince = 0;
      if (!since) since = now;
      if (!generating && now - since >= (CFG.showAfter || 1500)) {
        generating = true; readyEl.classList.remove('on');
        const open = (frame && !panel.classList.contains('hidden')) || (popup && !popup.closed);
        if (open) send({ type: 'mesai:generating', src: site.id });
        else if (!muted) { btn.classList.remove('hidden'); shown = true; }
      }
    } else {
      since = 0;
      if (generating) {
        if (!goneSince) goneSince = now;
        if (now - goneSince >= (CFG.doneAfter || 900)) {
          generating = false; goneSince = 0;
          const open = (frame && !panel.classList.contains('hidden')) || (popup && !popup.closed);
          if (open) { send({ type: 'mesai:answer-ready', src: site.id }); readyEl.classList.add('on'); }
          if (shown) { btn.classList.add('hidden'); shown = false; }
        }
      }
    }
    rootEl.dataset.state = generating ? 'generating' : 'idle'; // for tests
  }
  let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; setTimeout(() => { pending = false; tick(); }, 250); })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-testid', 'class', 'hidden', 'style'] });
  setInterval(tick, 700); // covers the show/done delays when the DOM is quiet
})();
