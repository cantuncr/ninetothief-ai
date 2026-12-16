// Menu-bar panel: live AI status + timer, play / pause, your play stats, opt-in AI usage. Data comes from main.
(() => {
  'use strict';
  const $ = id => document.getElementById(id), api = window.ntt;
  let st = null, t = k => (st && st.t[k]) || k, tick = 0;
  const fmt = (k, v) => t(k).replace(/\{(\w+)\}/g, (m, x) => v && v[x] != null ? v[x] : m);
  const clock = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
  const mins = ms => { const m = Math.round(ms / 60000); return m < 60 ? m + (st.lang === 'tr' ? ' dk' : ' min') : (m / 60).toFixed(m < 600 ? 1 : 0) + (st.lang === 'tr' ? ' sa' : ' h'); };
  const tok = n => n >= 1e9 ? (n / 1e9).toFixed(1) + 'B' : n >= 1e6 ? (n / 1e6).toFixed(n >= 1e8 ? 0 : 1) + 'M' : n >= 1e3 ? Math.round(n / 1e3) + 'K' : String(n);
  const el = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };

  function texts() { document.querySelectorAll('[data-t]').forEach(e => { e.textContent = t(e.dataset.t); }); $('gear').title = t('p.settings'); }
  function status() {
    const s = st.status, box = $('state');
    box.className = 'state' + (s.busy ? ' busy' : s.done ? ' done' : '');
    $('stateText').textContent = s.paused ? fmt('p.paused', { time: s.pausedUntil }) : s.busy ? fmt('p.working', { tools: s.tools }) : s.done ? s.done : t('p.ready');
    clearInterval(tick);
    const upd = () => { $('timer').textContent = s.since ? clock(Date.now() - s.since) : s.lastMs ? clock(s.lastMs) : ''; };
    upd(); if (s.since) tick = setInterval(upd, 1000);
    $('pause').textContent = s.paused ? t('p.resume') : t('p.pause');
    $('key').textContent = st.hotkey;
  }
  function stats() {
    const s = st.stats; $('sToday').textContent = mins(s.today.playMs); $('sStreak').textContent = fmt('p.days', { n: s.streak }); $('sAi').textContent = mins(s.today.aiMs);
    const max = Math.max(1, ...s.days.map(d => Math.max(d.playMs, d.aiMs))), bars = $('bars'); bars.innerHTML = '';
    const wd = new Intl.DateTimeFormat(st.lang, { weekday: 'narrow' });
    s.days.forEach((d, i) => {
      const b = el('div', 'bar' + (i === 6 ? ' today' : '')), stk = el('div', 'st'), p = el('i', 'p'), a = el('i', 'a');
      p.style.height = Math.round(d.playMs / max * 56) + 'px'; a.style.height = Math.round(d.aiMs / max * 56) + 'px';
      p.title = mins(d.playMs); a.title = mins(d.aiMs);
      stk.append(p, a); b.append(stk, el('span', '', wd.format(new Date(d.day + 'T12:00:00')))); bars.appendChild(b);
    });
  }
  function usage() {
    const on = !!st.usageEnabled; $('usageOn').checked = on; $('uOff').hidden = on; const box = $('uOn'); box.hidden = !on; if (!on) return;
    const u = st.usage; box.innerHTML = '';
    if (!u) { box.appendChild(el('div', 'u-sub', t('p.usage.loading'))); return; }
    if (!u.claude && !u.codex) { box.appendChild(el('div', 'u-sub', t('p.usage.none'))); return; }
    if (u.claude) {
      box.appendChild(el('div', 'u-lbl', t('p.claude.block')));
      const r = el('div', 'u-row'); r.append(el('span', 'u-big', tok(u.claude.block.tokens) + ' ' + t('p.tokens')),
        el('span', 'u-sub', u.claude.block.resetAt ? fmt('p.claude.reset', { time: new Date(u.claude.block.resetAt).toLocaleTimeString(st.lang, { hour: '2-digit', minute: '2-digit' }) }) : ''));
      box.appendChild(r);
      box.appendChild(el('div', 'u-sub', `${t('p.claude.today')} ${tok(u.claude.today)} · ${t('p.claude.week')} ${tok(u.claude.week)}`));
    }
    if (u.codex && u.codex.limits) {
      box.appendChild(el('div', 'u-lbl', t('p.codex')));
      for (const [k, lab] of [['primary', 'p.codex.5h'], ['secondary', 'p.codex.week']]) {
        const L = u.codex.limits[k]; if (!L) continue;
        const row = el('div', 'lim'), m = el('div', 'meter'), f = el('i'); f.style.width = Math.min(100, L.used) + '%'; f.style.backgroundPosition = -Math.min(100, L.used) * 2 + 'px 0'; m.appendChild(f);
        row.append(el('span', '', t(lab)), m, el('b', '', Math.round(L.used) + '%')); box.appendChild(row);
      }
    }
    if (u.projects && u.projects.length) {
      box.appendChild(el('div', 'u-lbl', t('p.projects')));
      const max = Math.max(1, ...u.projects.map(p => p.claude + p.codex));
      for (const p of u.projects) {
        const r = el('div', 'proj'), bar = el('div', 'pb'), c = el('i', 'c'), x = el('i', 'x');
        c.style.width = (p.claude / max * 100) + '%'; x.style.width = (p.codex / max * 100) + '%'; bar.append(c, x);
        r.append(el('span', 'nm', p.project), el('span', 'v', tok(p.claude + p.codex)), bar); box.appendChild(r);
      }
    }
    box.appendChild(el('div', 'note', t('p.usageNote')));
  }
  function render() { texts(); status(); stats(); usage(); $('ver').textContent = 'v' + st.version; requestAnimationFrame(() => api.act('size', document.querySelector('.pop').offsetHeight + 14)); }

  $('play').onclick = () => api.act('play');
  $('pause').onclick = () => api.act(st.status.paused ? 'resume' : 'pause');
  $('gear').onclick = $('settings').onclick = () => api.act('settings');
  $('quit').onclick = () => api.act('quit');
  $('usageOn').onchange = e => api.act('usage', e.target.checked);
  api.on(s => { st = s; render(); });
  api.act('hello');
})();
