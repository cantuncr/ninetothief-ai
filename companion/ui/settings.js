// Settings page: tabs (game window / AI tools / more), saves on every change. Strings come from locales/*.json.
(async () => {
  'use strict';
  const $ = id => document.getElementById(id), $$ = s => [...document.querySelectorAll(s)];
  let st = await ntt.get(), t = k => st.t[k] || k, pending = null;
  const fmt = (k, v) => t(k).replace(/\{(\w+)\}/g, (m, x) => v && v[x] != null ? v[x] : m);
  function texts() { $$('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); }); document.title = t('set.title'); }

  // tabs
  for (const b of $$('.tab')) b.onclick = () => { $$('.tab').forEach(x => x.classList.toggle('on', x === b)); $$('[data-pane]').forEach(p => { p.hidden = p.dataset.pane !== b.dataset.tab; }); };

  // shortcut: shown as ⌥⌘9 on a Mac, recorded by pressing the keys; stored as an Electron accelerator
  const MAC = /Mac/.test(navigator.platform);
  let accel = '';
  const pretty = a => !MAC ? a.replace(/CommandOrControl/g, 'Ctrl') : a.split('+').map(k => ({ Alt: '⌥', Option: '⌥', CommandOrControl: '⌘', Command: '⌘', Cmd: '⌘', Control: '⌃', Ctrl: '⌃', Shift: '⇧' }[k] || k)).join('');
  function showKey() { $('hotkey').value = pretty(accel); }
  $('hotkey').addEventListener('keydown', e => {
    e.preventDefault(); if (['Meta', 'Control', 'Alt', 'Shift'].includes(e.key)) return;
    if (e.key === 'Escape') { showKey(); $('hotkey').blur(); return; }
    const mods = []; if (e.ctrlKey && MAC) mods.push('Control'); if (e.altKey) mods.push('Alt'); if (e.shiftKey) mods.push('Shift'); if (e.metaKey || (e.ctrlKey && !MAC)) mods.push('CommandOrControl');
    if (!mods.length) return;
    const k = e.code.startsWith('Key') ? e.code.slice(3) : e.code.startsWith('Digit') ? e.code.slice(5) : e.key.length === 1 ? e.key.toUpperCase() : e.key;
    accel = mods.concat(k).join('+'); showKey(); $('hotkey').blur(); save();
  });
  $('hotkey').addEventListener('focus', () => { $('hotkey').value = '…'; });
  $('hotkey').addEventListener('blur', showKey);
  function fill() {
    const s = st.settings;
    for (const k of ['gameUrl', 'debounceSec', 'autoHideSec', 'idleMin']) $(k).value = s[k];
    accel = s.hotkey || ''; showKey();
    for (const k of ['osNotifications', 'experimentalWatcher']) $(k).checked = !!s[k];
    $('login').checked = !!st.login;
    $('lang').innerHTML = ''; [['auto', t('set.lang.auto')]].concat(st.languages).forEach(([v, n]) => { const o = new Option(n, v); o.selected = s.lang === v; $('lang').add(o); });
    $('info').textContent = fmt('set.info', { port: st.port, file: st.tokenFile });
    tools();
  }
  function tools() {
    const ul = $('tools'); ul.innerHTML = '';
    const list = st.integrations.slice().sort((a, b) => (b.integrated - a.integrated) || (b.detected - a.detected));
    for (const x of list) {
      const li = document.createElement('li'); if (!x.detected && !x.integrated) li.className = 'missing';
      const nm = document.createElement('div'); nm.className = 'nm';
      const b = document.createElement('b'); b.textContent = x.name; nm.appendChild(b);
      const sm = document.createElement('small'); sm.textContent = (x.detected ? t('int.detected') : t('int.missing')) + ' · ' + (x.lastAgo ? fmt('int.last', { ago: x.lastAgo }) : t('int.never')); nm.appendChild(sm);
      if (x.notes && x.integrated) { const n = document.createElement('small'); n.textContent = x.notes; nm.appendChild(n); }
      li.appendChild(nm);
      if (x.beta) { const p = document.createElement('span'); p.className = 'pill beta'; p.textContent = t('int.beta'); p.title = x.beta; li.appendChild(p); }
      const p = document.createElement('span'); p.className = 'pill ' + (x.integrated ? 'on' : 'off'); p.textContent = x.integrated ? t('int.on') : t('int.off'); li.appendChild(p);
      const btn = document.createElement('button'); btn.className = x.integrated ? 'rm' : 'add';
      btn.textContent = x.integrated ? t('set.int.remove') : t('set.int.install');
      btn.onclick = () => review(x, x.integrated); li.appendChild(btn);
      ul.appendChild(li);
    }
  }
  async function review(x, remove) {
    $('msg').textContent = '';
    const p = await ntt.plan(x.id, remove);
    if (p.error) { $('msg').textContent = fmt('int.error', { tool: x.name, msg: p.error }); return; }
    if (!p.changes.length) { $('msg').textContent = fmt('int.nothing', { tool: x.name }); return; }
    pending = { x, remove };
    $('diff').textContent = fmt(remove ? 'int.confirm.uninstall' : 'int.confirm.install', { tool: x.name }) + '\n\n' + p.changes.map(c => c.file + '\n' + c.diff).join('\n\n') + (p.notes ? '\n\n' + p.notes : '');
    $('review').hidden = false; $('review').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }
  $('cancel').onclick = () => { pending = null; $('review').hidden = true; };
  $('apply').onclick = async () => {
    if (!pending) return; const { x, remove } = pending; pending = null; $('review').hidden = true;
    const r = await ntt.apply(x.id, remove);
    $('msg').textContent = r.error ? fmt('int.error', { tool: x.name, msg: r.error }) : fmt('int.done', { tool: x.name }) + (r.notes ? ' — ' + r.notes : '');
    st = await ntt.get(); tools();
  };

  // save on every change (numbers/text a moment after typing stops)
  let saveT = 0, savedT = 0;
  async function save() {
    const patch = { gameUrl: $('gameUrl').value, debounceSec: +$('debounceSec').value, autoHideSec: +$('autoHideSec').value, idleMin: +$('idleMin').value, hotkey: accel,
      osNotifications: $('osNotifications').checked, experimentalWatcher: $('experimentalWatcher').checked, lang: $('lang').value, login: $('login').checked };
    const langChanged = patch.lang !== st.settings.lang;
    const r = await ntt.save(patch);
    if (r && r.error) { $('msg').textContent = r.error; return; }
    st = await ntt.get(); t = k => st.t[k] || k;
    if (langChanged) { texts(); fill(); }
    const s = $('saved'); s.classList.add('show'); clearTimeout(savedT); savedT = setTimeout(() => s.classList.remove('show'), 1400);
  }
  const soon = () => { clearTimeout(saveT); saveT = setTimeout(save, 450); };
  for (const id of ['osNotifications', 'login', 'experimentalWatcher', 'lang']) $(id).addEventListener('change', save);
  for (const id of ['debounceSec', 'autoHideSec', 'idleMin', 'gameUrl']) { $(id).addEventListener('input', soon); $(id).addEventListener('change', save); }
  for (const b of $$('.step')) b.onclick = () => { const i = $(b.dataset.for); i.value = Math.max(+i.min || 0, Math.min(+i.max || 600, (+i.value || 0) + +b.dataset.d)); soon(); };

  texts(); fill();
})();
