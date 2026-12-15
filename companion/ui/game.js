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
  api.on(msg => {
    if (msg.type === 'init') {
      const u = new URL(msg.url); target = u.origin === 'null' ? '*' : u.origin;
      document.documentElement.lang = msg.lang; $('min').title = msg.t.min; $('close').title = msg.t.close;
      if (frame.src !== u.href) { loaded = false; frame.src = u.href; }
    } else if (msg.type === 'status') status.textContent = msg.text;
    else if (msg.type === 'banner') { showBanner(msg.text, msg.cls); api.report('banner', { text: msg.text, cls: msg.cls }); }
    else if (msg.type === 'game') post(msg.payload);
  });
  api.send('ready');
})();
