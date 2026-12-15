// Extension page shown inside the in-page panel: embeds the game and relays "generating" / "answer ready" from the
// content script (our parent frame) to the game. Living on the extension origin keeps the AI site's CSP out of the way.
(() => {
  'use strict';
  let url; try { url = new URL(decodeURIComponent(location.hash.slice(1))); } catch (e) { return; }
  if (!/^https?:$|^file:$/.test(url.protocol)) return;
  const f = document.createElement('iframe');
  f.allow = 'autoplay; fullscreen; gamepad; pointer-lock; screen-wake-lock';
  f.src = url.href; document.body.appendChild(f);
  addEventListener('focus', () => { try { f.focus(); } catch (e) { } });
  const target = url.origin === 'null' ? '*' : url.origin;
  const queue = []; let loaded = false;
  f.addEventListener('load', () => { loaded = true; try { f.focus(); } catch (e) { } setTimeout(() => { while (queue.length) f.contentWindow.postMessage(queue.shift(), target); }, 2500); });
  addEventListener('message', e => {
    if (e.source !== window.parent) return;
    const d = e.data; if (!d || typeof d.type !== 'string' || !d.type.startsWith('mesai:')) return;
    const m = { type: d.type, src: String(d.src || '').slice(0, 24) };
    if (!loaded) queue.push(m); else f.contentWindow.postMessage(m, target);
  });
})();
