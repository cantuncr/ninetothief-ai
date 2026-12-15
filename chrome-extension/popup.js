// Toolbar popup and options page. Reads and writes only the preferences in settings.js.
(() => {
  'use strict';
  const ST = globalThis.NTT_SETTINGS, CFG = globalThis.MESAI_SITES, $ = id => document.getElementById(id);
  const msg = k => { try { return chrome.i18n.getMessage(k); } catch (e) { return ''; } };
  for (const el of document.querySelectorAll('[data-m]')) { const t = msg(el.dataset.m); if (t) el.textContent = t; }
  document.documentElement.lang = (chrome.i18n.getUILanguage && chrome.i18n.getUILanguage()) || 'en';
  let S, savedT;
  const flash = () => { $('saved').classList.add('on'); clearTimeout(savedT); savedT = setTimeout(() => $('saved').classList.remove('on'), 900); };
  const save = () => ST.save(S).then(flash);
  function seg(id, key, num) {
    const box = $(id), sync = () => box.querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', String(String(S[key]) === b.dataset.v)));
    box.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; S[key] = num ? +b.dataset.v : b.dataset.v; sync(); save(); });
    sync();
  }
  ST.load().then(v => {
    S = v;
    for (const k of ['enabled', 'auto', 'sound']) { $(k).checked = !!S[k]; $(k).onchange = () => { S[k] = $(k).checked; render(); save(); }; }
    seg('delay', 'delay', true); seg('size', 'size', false);
    const box = $('sites');
    for (const s of CFG.sites) {
      const l = document.createElement('label'); l.className = 'chip';
      l.innerHTML = '<input type="checkbox"><span></span>'; l.querySelector('span').textContent = s.name || s.id;
      const i = l.querySelector('input'); i.checked = S.sites[s.id] !== false;
      i.onchange = () => { S.sites[s.id] = i.checked; save(); };
      box.appendChild(l);
    }
    render();
  });
  function render() { document.querySelectorAll('.card .row:not(:first-child), .card + .card').forEach(el => { el.style.opacity = S.enabled ? '' : '.45'; }); }
  $('play').onclick = () => chrome.runtime.sendMessage({ type: 'ntt:play' }, () => { void chrome.runtime.lastError; window.close(); });
  const full = $('full'); if (full) full.onclick = e => { e.preventDefault(); chrome.runtime.openOptionsPage(); };
  try { chrome.commands.getAll(c => { const k = (c || []).find(x => x.name === 'open-game'); if (k && k.shortcut) $('kbd').textContent = k.shortcut; }); } catch (e) { }
})();
