// Shell around the game: a thin draggable bar (status, banner, minimize/close) + the game in an iframe.
// Messages from the main process are relayed to the game with postMessage (same API the browser extension uses).
(() => {
  'use strict';
  const $ = id => document.getElementById(id), api = window.ntt;
  const frame = $('game'), banner = $('banner'), status = $('status');
  let target = '*', loaded = false; const queue = [];
  const post = m => { if (!loaded) return queue.push(m); frame.contentWindow.postMessage(m, target); api.report('postMessage', m); };
  frame.addEventListener('load', () => { loaded = true; api.report('game-loaded', {}); setTimeout(() => { while (queue.length) post(queue.shift()); }, 2500); });
  addEventListener('message', e => { // the game acknowledges "answer ready" with {type:'mesai:ack'}
    if (e.source === frame.contentWindow && e.data && e.data.type === 'mesai:ack') api.report('ack', {});
  });
  const showBanner = (text, cls) => { banner.textContent = text; banner.className = cls; banner.hidden = !text; };
  banner.onclick = () => { showBanner('', ''); post({ type: 'mesai:dismiss' }); };
  $('min').onclick = () => api.send('minimize');
  $('close').onclick = () => api.send('close');
  // AI status lives here, in the title bar: animated dots + a running timer while it works, the total when it is done
  const dots = $('dots'), timer = $('timer'); let t0 = 0, tick = 0;
  const fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  function working(on) {
    clearInterval(tick); dots.hidden = !on; document.body.classList.toggle('busy', on);
    if (on) { if (!t0) t0 = Date.now(); timer.hidden = false; const upd = () => { timer.textContent = fmt(Date.now() - t0); }; upd(); tick = setInterval(upd, 1000); }
    else if (t0) { timer.textContent = '✓ ' + fmt(Date.now() - t0); t0 = 0; }
  }
  api.on(msg => {
    if (msg.type === 'init') {
      const u = new URL(msg.url); target = u.origin === 'null' ? '*' : u.origin;
      document.documentElement.lang = msg.lang; $('min').title = msg.t.min; $('close').title = msg.t.close;
      if (frame.src !== u.href) { loaded = false; frame.src = u.href; }
    } else if (msg.type === 'status') status.textContent = msg.text;
    else if (msg.type === 'banner') { showBanner(msg.text, msg.cls); api.report('banner', { text: msg.text, cls: msg.cls }); }
    else if (msg.type === 'game') {
      post(msg.payload);
      if (msg.payload.type === 'mesai:generating') working(true);
      else if (msg.payload.type === 'mesai:answer-ready') working(false);
    }
  });
  api.send('ready');
})();
