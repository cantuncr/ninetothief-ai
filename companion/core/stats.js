// Local play stats (~/.ntt/stats.json): minutes in the game window, rounds opened, time your AI worked. Never sent anywhere.
'use strict';
const fs = require('fs'), path = require('path');
const day = (t = Date.now()) => new Date(t).toISOString().slice(0, 10);
function Stats(home) {
  const file = path.join(home, 'stats.json');
  let d = {}; try { d = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (e) { }
  d.days = d.days || {};
  let saveT = 0; const save = () => { clearTimeout(saveT); saveT = setTimeout(() => { try { fs.mkdirSync(home, { recursive: true }); fs.writeFileSync(file, JSON.stringify(d) + '\n'); } catch (e) { } }, 1500); };
  const today = () => d.days[day()] = d.days[day()] || { playMs: 0, opens: 0, aiMs: 0, tasks: 0 };
  let playing = 0;
  return {
    playStart() { if (!playing) playing = Date.now(); },
    playStop() { if (playing) { today().playMs += Date.now() - playing; playing = 0; save(); } },
    opened() { today().opens++; save(); },
    task(ms) { const t = today(); t.tasks++; t.aiMs += Math.max(0, ms); save(); },
    summary() {
      const live = playing ? Date.now() - playing : 0, now = Date.now();
      const range = n => { let p = 0, o = 0, a = 0, k = 0; for (let i = 0; i < n; i++) { const x = d.days[day(now - i * 864e5)]; if (x) { p += x.playMs; o += x.opens; a += x.aiMs; k += x.tasks; } } return { playMs: p + live, opens: o, aiMs: a, tasks: k }; };
      let streak = 0; for (let i = 0; i < 365; i++) { const x = d.days[day(now - i * 864e5)]; if (x && x.playMs > 0) streak++; else if (i) break; }
      const week = []; for (let i = 6; i >= 0; i--) { const x = d.days[day(now - i * 864e5)] || {}; week.push({ day: day(now - i * 864e5), playMs: (x.playMs || 0) + (i === 0 ? live : 0), aiMs: x.aiMs || 0 }); }
      return { today: range(1), week: range(7), streak, days: week };
    },
    flush() { this.playStop(); clearTimeout(saveT); try { fs.writeFileSync(file, JSON.stringify(d) + '\n'); } catch (e) { } },
  };
}
module.exports = { Stats };
