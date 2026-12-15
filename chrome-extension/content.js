// Nine to Thief extension content script. Privacy: it only checks whether the site's "stop generating" element EXISTS
// (selectors in sites.js). It never reads messages, prompts or any page text, and sends nothing anywhere.
(() => {
  'use strict';
  const CFG = globalThis.MESAI_SITES, ST = globalThis.NTT_SETTINGS;
  if (!CFG || !ST || globalThis.__mesaiWait) return; globalThis.__mesaiWait = true;
  const host = location.hostname;
  const site = CFG.sites.find(s => s.hosts.some(h => h === host || (h.startsWith('*') && host.endsWith(h.slice(1)))));
  if (!site) return;
  const msg = (k, fb) => { try { return (chrome.i18n && chrome.i18n.getMessage(k)) || fb; } catch (e) { return fb; } };
  const res = p => chrome.runtime.getURL(p);
  const sel = site.generating.join(',');
  const gameUrl = new URL(CFG.gameUrl); gameUrl.searchParams.set('src', site.id);
  const gameOrigin = gameUrl.origin === 'null' ? '*' : gameUrl.origin;
  let S = Object.assign({}, ST.DEFAULTS);

  // brand fonts, under names no site uses (a strict page CSP may block them: the UI then falls back to system fonts)
  try {
    for (const [fam, file, w] of [['NTT Paytone', 'fonts/paytone.woff2', '400'], ['NTT Nunito', 'fonts/nunito.woff2', '200 1000']]) {
      const f = new FontFace(fam, `url("${res(file)}")`, { weight: w }); document.fonts.add(f); f.load().catch(() => { });
    }
  } catch (e) { }

  // ---------------------------------------------------------------- UI (shadow DOM: the site's CSS can't touch it)
  const rootEl = document.createElement('div'); rootEl.id = 'mesai-wait-root';
  const sh = rootEl.attachShadow({ mode: 'closed' });
  sh.innerHTML = `<style>
    :host { all: initial; }
    * { box-sizing: border-box; }
    .hidden { display: none !important; }
    .d { font-family: 'NTT Paytone', 'Arial Black', system-ui, sans-serif; font-weight: 400; }
    .btn { all: unset; position: fixed; right: 20px; bottom: 92px; z-index: 2147483646; cursor: pointer; display: grid; grid-template-columns: auto 1fr auto;
      align-items: center; gap: 10px; width: 236px; padding: 16px 12px 12px 12px; background: #ffd43b; color: #241c15; border-radius: 3px 3px 12px 3px;
      font: 800 12px/1.25 'NTT Nunito', system-ui, -apple-system, 'Segoe UI', sans-serif;
      box-shadow: 0 1px 0 rgba(0,0,0,.08), 5px 7px 0 rgba(36,28,21,.85); transform: rotate(-2deg); transform-origin: 80% 100%;
      animation: in .42s cubic-bezier(.2,1.6,.4,1) both, wob 3.2s ease-in-out .6s infinite; }
    .btn::before { content: ''; position: absolute; left: 50%; top: -9px; width: 78px; height: 20px; margin-left: -39px; background: rgba(255,255,255,.62);
      transform: rotate(3deg); box-shadow: 0 1px 2px rgba(0,0,0,.12); }
    .btn:hover { animation: none; transform: rotate(0) translateY(-2px) scale(1.03); }
    .btn:focus-visible { outline: 3px solid #e2321f; outline-offset: 3px; }
    .btn img { width: 58px; height: auto; display: block; }
    .btn .t { font-family: 'NTT Paytone', 'Arial Black', system-ui, sans-serif; font-size: 19px; line-height: 1; display: block; letter-spacing: -.2px; }
    .btn .s { display: block; margin-top: 3px; opacity: .78; }
    .btn .x { all: unset; align-self: start; width: 22px; height: 22px; border-radius: 50%; text-align: center; font: 900 15px/22px system-ui, sans-serif; color: #241c15; opacity: .55; }
    .btn .x:hover, .btn .x:focus-visible { opacity: 1; background: rgba(36,28,21,.12); }
    @keyframes in { from { opacity: 0; transform: translateY(26px) rotate(4deg) scale(.9); } }
    @keyframes wob { 0%, 86%, 100% { transform: rotate(-2deg); } 90% { transform: rotate(1.5deg); } 94% { transform: rotate(-3deg); } }

    .panel { position: fixed; right: 16px; bottom: 16px; z-index: 2147483647; width: 500px; height: 372px; min-width: 340px; min-height: 250px; max-width: 96vw; max-height: 90vh;
      background: #241c15; border: 3px solid #241c15; border-radius: 12px; overflow: hidden; display: flex; flex-direction: column; resize: both; direction: rtl;
      box-shadow: 7px 8px 0 rgba(36,28,21,.55), 0 14px 46px rgba(0,0,0,.35); animation: pin .3s cubic-bezier(.2,1.4,.4,1) both; }
    .panel > * { direction: ltr; }
    .panel.big { width: 880px; height: 580px; }
    @keyframes pin { from { opacity: 0; transform: translateY(18px) scale(.96); } }
    .bar { display: flex; align-items: center; gap: 8px; padding: 6px 6px 6px 10px; background: #ffd43b; color: #241c15; font: 800 12px 'NTT Nunito', system-ui, sans-serif; user-select: none; }
    .bar img { height: 22px; width: auto; display: block; }
    .bar .title { flex: 1; font-family: 'NTT Paytone', 'Arial Black', system-ui, sans-serif; font-size: 14px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
    .bar button { all: unset; cursor: pointer; width: 26px; height: 26px; border-radius: 7px; display: grid; place-items: center; background: rgba(36,28,21,.08); }
    .bar button:hover, .bar button:focus-visible { background: #241c15; color: #ffd43b; }
    .bar svg { width: 14px; height: 14px; stroke: currentColor; fill: none; stroke-width: 2.4; stroke-linecap: round; stroke-linejoin: round; }
    .ready { display: none; align-items: center; gap: 5px; background: #2fb35a; color: #fff; border-radius: 99px; padding: 3px 10px 3px 8px; font-weight: 900; white-space: nowrap;
      box-shadow: 0 0 0 0 rgba(47,179,90,.6); animation: pulse 1.4s ease-out infinite; }
    .ready.on { display: inline-flex; }
    @keyframes pulse { to { box-shadow: 0 0 0 9px rgba(47,179,90,0); } }
    .wait { display: none; color: #7a5b00; font-weight: 800; white-space: nowrap; } .wait.on { display: inline; }
    .wait i { display: inline-block; width: 6px; height: 6px; border-radius: 50%; background: #e2321f; margin-right: 5px; vertical-align: 1px; animation: blink 1s infinite; }
    @keyframes blink { 50% { opacity: .2; } }
    iframe { flex: 1; border: 0; width: 100%; background: #000; }
    @media (prefers-reduced-motion: reduce) { .btn, .panel, .ready, .wait i { animation: none !important; } }
  </style>
  <button class="btn hidden" type="button"><img alt="" src="${res('img/mark.png')}"><span><span class="t"></span><span class="s"></span></span><span class="x" role="button" tabindex="0">×</span></button>
  <div class="panel hidden" role="dialog"><div class="bar"><img alt="" src="${res('img/mark.png')}"><span class="title"></span>
    <span class="wait"><i></i><span class="wt"></span></span><span class="ready">✓ <span class="rt"></span></span>
    <button class="size" type="button"><svg viewBox="0 0 24 24"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg></button>
    <button class="pop" type="button"><svg viewBox="0 0 24 24"><path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/></svg></button>
    <button class="close" type="button"><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg></button></div></div>`;
  const $ = s => sh.querySelector(s);
  const btn = $('.btn'), panel = $('.panel'), readyEl = $('.ready'), waitEl = $('.wait');
  $('.t').textContent = msg('play', 'Clock in'); $('.s').textContent = msg('playSub', 'A 90-second heist while it writes');
  $('.x').title = $('.x').ariaLabel = msg('hide', 'Hide for this tab');
  $('.title').textContent = msg('panelTitle', 'Nine to Thief · Quick Shift'); panel.ariaLabel = msg('panelTitle', 'Nine to Thief');
  for (const [c, k, fb] of [['.pop', 'popOut', 'Pop out'], ['.size', 'bigger', 'Bigger / smaller'], ['.close', 'close', 'Close']]) { $(c).title = $(c).ariaLabel = msg(k, fb); }
  $('.rt').textContent = msg('ready', 'Answer ready'); $('.wt').textContent = msg('writing', 'AI is writing');
  (document.body || document.documentElement).appendChild(rootEl);

  let frame = null, popup = null, muted = false;
  const isOpen = () => (frame && !panel.classList.contains('hidden')) || (popup && !popup.closed);
  function send(m) { // to the game: through the panel page (extension origin) and/or the popped-out window
    try { if (frame && frame.contentWindow) frame.contentWindow.postMessage(m, '*'); } catch (e) { }
    try { if (popup && !popup.closed) popup.postMessage(m, gameOrigin); } catch (e) { }
  }
  function openPanel() {
    btn.classList.add('hidden');
    panel.classList.toggle('big', S.size === 'big');
    if (!frame) {
      frame = document.createElement('iframe');
      frame.allow = 'autoplay; fullscreen; gamepad; pointer-lock; screen-wake-lock';
      frame.src = res('panel.html') + '#' + encodeURIComponent(gameUrl.href);
      frame.addEventListener('load', () => { try { frame.focus(); } catch (e) { } });
      panel.appendChild(frame);
    }
    panel.classList.remove('hidden');
    try { frame.focus(); } catch (e) { }
    waitEl.classList.toggle('on', generating);
    if (generating) setTimeout(() => send({ type: 'mesai:generating', src: site.id }), 1500);
  }
  function closePanel() { panel.classList.add('hidden'); if (frame) { frame.remove(); frame = null; } readyEl.classList.remove('on'); waitEl.classList.remove('on'); }
  btn.onclick = e => { if (e.target.closest('.x')) { muted = true; btn.classList.add('hidden'); return; } openPanel(); };
  $('.x').onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); muted = true; btn.classList.add('hidden'); } };
  $('.close').onclick = closePanel;
  $('.size').onclick = () => panel.classList.toggle('big');
  $('.pop').onclick = () => { popup = window.open(gameUrl.href, 'mesai-wait', 'popup,width=600,height=440'); closePanel(); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && !panel.classList.contains('hidden') && sh.activeElement) closePanel(); });

  // keyboard shortcut / toolbar "Play now" (service worker → this tab)
  try { chrome.runtime.onMessage.addListener((m, _s, reply) => { if (m && m.type === 'ntt:open') { openPanel(); reply({ ok: true }); } }); } catch (e) { }

  function chime() { // tiny two-note "ding" made on the fly (no audio file, nothing loaded)
    if (!S.sound) return;
    try {
      const A = new (window.AudioContext || window.webkitAudioContext)(), t = A.currentTime;
      [[880, 0], [1320, .12]].forEach(([f, d]) => {
        const o = A.createOscillator(), g = A.createGain(); o.type = 'triangle'; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + d); g.gain.linearRampToValueAtTime(.12, t + d + .02); g.gain.exponentialRampToValueAtTime(.001, t + d + .35);
        o.connect(g).connect(A.destination); o.start(t + d); o.stop(t + d + .4);
      });
      setTimeout(() => A.close(), 900);
    } catch (e) { }
  }

  // ---------------------------------------------------------------- detection: presence of the Stop button only
  let generating = false, since = 0, goneSince = 0, shown = false;
  const present = () => { const el = document.querySelector(sel); return !!(el && el.getClientRects().length); };
  function tick() {
    const now = Date.now(), p = present(), on = ST.siteOn(S, site.id);
    if (!on && !isOpen()) { btn.classList.add('hidden'); shown = false; }
    if (p) {
      goneSince = 0;
      if (!since) since = now;
      if (!generating && now - since >= (S.delay || CFG.showAfter || 1500)) {
        generating = true; readyEl.classList.remove('on');
        if (isOpen()) { send({ type: 'mesai:generating', src: site.id }); waitEl.classList.add('on'); }
        else if (on && S.auto && !muted) openPanel();
        else if (on && !muted) { btn.classList.remove('hidden'); shown = true; }
      }
    } else {
      since = 0;
      if (generating) {
        if (!goneSince) goneSince = now;
        if (now - goneSince >= (CFG.doneAfter || 900)) {
          generating = false; goneSince = 0; waitEl.classList.remove('on');
          if (isOpen()) { send({ type: 'mesai:answer-ready', src: site.id }); readyEl.classList.add('on'); chime(); }
          if (shown) { btn.classList.add('hidden'); shown = false; }
        }
      }
    }
    rootEl.dataset.state = generating ? 'generating' : 'idle'; // for tests
  }
  ST.load().then(v => { S = v; tick(); });
  ST.onChange(v => { S = v; tick(); });
  let pending = false;
  new MutationObserver(() => { if (pending) return; pending = true; setTimeout(() => { pending = false; tick(); }, 250); })
    .observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['aria-label', 'data-testid', 'class', 'hidden', 'style'] });
  setInterval(tick, 700); // covers the show/done delays when the DOM is quiet
})();
