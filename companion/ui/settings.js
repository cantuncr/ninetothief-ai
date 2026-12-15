// Settings page: general options + per-tool integrations (diff -> apply). Strings come from locales/*.json.
(async () => {
  'use strict';
  const $ = id => document.getElementById(id);
  let st = await ntt.get(), t = k => st.t[k] || k, pending = null;
  const fmt = (k, v) => t(k).replace(/\{(\w+)\}/g, (m, x) => v && v[x] != null ? v[x] : m);
  function texts() { document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); }); document.title = t('set.title'); }
  function fill() {
    const s = st.settings;
    for (const k of ['gameUrl', 'debounceSec', 'idleMin', 'hotkey']) $(k).value = s[k];
    for (const k of ['osNotifications', 'experimentalWatcher']) $(k).checked = !!s[k];
    $('login').checked = !!st.login;
    $('lang').innerHTML = ''; [['auto', t('set.lang.auto')]].concat(st.languages).forEach(([v, n]) => { const o = new Option(n, v); o.selected = s.lang === v; $('lang').add(o); });
    $('info').textContent = fmt('set.info', { port: st.port, file: st.tokenFile });
    tools();
  }
  function tools() {
    const tb = $('tools').tBodies[0]; tb.innerHTML = '';
    for (const x of st.integrations) {
      const tr = tb.insertRow(), a = tr.insertCell(), b = tr.insertCell(), c = tr.insertCell();
      a.textContent = x.name;
      if (x.beta) { const s = document.createElement('span'); s.className = 'beta'; s.textContent = t('int.beta'); s.title = x.beta; a.appendChild(s); }
      b.className = 'st';
      const on = document.createElement('span'); on.className = x.integrated ? 'on' : ''; on.textContent = x.integrated ? t('int.on') : t('int.off');
      b.append(on, ' · ' + (x.detected ? t('int.detected') : t('int.missing')) + ' · ' + (x.lastAgo ? fmt('int.last', { ago: x.lastAgo }) : t('int.never')));
      if (x.notes) { const n = document.createElement('div'); n.textContent = x.notes; b.appendChild(n); }
      const btn = document.createElement('button'); btn.className = 'ghost';
      btn.textContent = x.integrated ? t('set.int.remove') : t('set.int.install');
      btn.onclick = () => review(x, x.integrated); c.appendChild(btn);
    }
  }
  async function review(x, remove) {
    $('msg').textContent = '';
    const p = await ntt.plan(x.id, remove);
    if (p.error) { $('msg').textContent = fmt('int.error', { tool: x.name, msg: p.error }); return; }
    if (!p.changes.length) { $('msg').textContent = fmt('int.nothing', { tool: x.name }); return; }
    pending = { x, remove };
    $('diff').textContent = fmt(remove ? 'int.confirm.uninstall' : 'int.confirm.install', { tool: x.name }) + '\n\n' + p.changes.map(c => c.file + '\n' + c.diff).join('\n\n') + (p.notes ? '\n\n' + p.notes : '');
    $('diff').hidden = $('diffBtns').hidden = false;
  }
  $('cancel').onclick = () => { pending = null; $('diff').hidden = $('diffBtns').hidden = true; };
  $('apply').onclick = async () => {
    if (!pending) return; const { x, remove } = pending; pending = null; $('diff').hidden = $('diffBtns').hidden = true;
    const r = await ntt.apply(x.id, remove);
    $('msg').textContent = r.error ? fmt('int.error', { tool: x.name, msg: r.error }) : fmt('int.done', { tool: x.name }) + (r.notes ? ' — ' + r.notes : '');
    st = await ntt.get(); tools();
  };
  $('save').onclick = async () => {
    const patch = { gameUrl: $('gameUrl').value, debounceSec: +$('debounceSec').value, idleMin: +$('idleMin').value, hotkey: $('hotkey').value,
      osNotifications: $('osNotifications').checked, experimentalWatcher: $('experimentalWatcher').checked, lang: $('lang').value, login: $('login').checked };
    const r = await ntt.save(patch);
    if (r && r.error) { $('msg').textContent = r.error; return; }
    st = await ntt.get(); t = k => st.t[k] || k; texts(); fill();
    $('saved').hidden = false; setTimeout(() => { $('saved').hidden = true; }, 1500);
  };
  texts(); fill();
})();
