// Session tracker: turns raw {tool, event, session} signals into "open the game", "answer ready", "needs you", "idle".
// Pure logic with injectable clock/timers so it can be tested without Electron.
'use strict';
const { EventEmitter } = require('events');

// Devin/Windsurf and Cursor also run Claude Code's hooks (~/.claude/settings.json), and Copilot reads a repo's
// .claude/settings.json. One real turn can then arrive twice, as "claude" and as the real tool, a moment apart.
// We keep the real tool's name and fold the "claude" copy into it.
const MIRRORS = new Set(['devin', 'windsurf', 'cursor', 'copilot']), MIRROR_MS = 2500;

class Sessions extends EventEmitter {
  // opts: debounceMs (a session must work this long before the game opens), idleMs (no stop after this -> idle),
  //       isPaused() -> bool, now(), setTimeout/clearTimeout (for tests)
  constructor(opts = {}) {
    super();
    this.o = Object.assign({ debounceMs: 12000, idleMs: 30 * 60000, isPaused: () => false, now: Date.now, setTimeout, clearTimeout, setInterval, clearInterval }, opts);
    this.map = new Map();          // key -> {tool, session, state:'working'|'waiting', since, last, opened, timer}
    this.lastByTool = {};          // tool -> {event, at}
    this.health = this.o.setInterval(() => this.checkIdle(), 30000);
    if (this.health && this.health.unref) this.health.unref();
  }
  key(tool, session) { return tool + ':' + (session || '-'); }
  set(k, v) { this.o[k] = v; }
  active() { return [...this.map.values()].map(s => ({ tool: s.tool, session: s.session, state: s.state, since: s.since, opened: s.opened })); }

  handle({ tool, event, session }) {
    const now = this.o.now();
    this.recent = this.recent || {};
    const r = this.recent[event];
    if (tool === 'claude') {
      if (r && MIRRORS.has(r.tool) && now - r.at < MIRROR_MS) return;               // the real tool already said it
      if (!this.map.has(this.key(tool, session))) {
        const m = [...this.map.values()].find(x => x.fromClaude);                    // a turn we relabelled earlier
        if (m) { tool = m.tool; session = m.session; }
      }
    } else if (MIRRORS.has(tool) && event === 'start' && !this.map.has(this.key(tool, session))) {
      const ck = this.key('claude', null), c = this.map.get(ck);
      if (c && now - c.since < MIRROR_MS) { this.map.delete(ck); c.tool = tool; c.fromClaude = true; this.map.set(this.key(tool, session), c); }
    }
    this.recent[event] = { tool, at: now };
    const k = this.key(tool, session);
    this.lastByTool[tool] = { event, at: now };
    let s = this.map.get(k);
    if (event === 'start') {
      if (s) { s.last = now; if (s.state === 'waiting') { s.state = 'working'; this.emit('resume', this.pub(s)); } return; } // repeated start (e.g. per model call): ignore
      s = { tool, session: session || null, state: 'working', since: now, last: now, opened: false, timer: null };
      this.map.set(k, s);
      s.timer = this.o.setTimeout(() => this.fire(s), this.o.debounceMs);
      this.emit('start', this.pub(s));
    } else if (event === 'wait') {
      if (!s) { s = { tool, session: session || null, state: 'waiting', since: now, last: now, opened: false, timer: null }; this.map.set(k, s); }
      s.state = 'waiting'; s.last = now;
      this.emit('wait', this.pub(s));          // "needs your input": never ends the match
    } else if (event === 'stop') {
      if (!s) { this.emit('stop', { tool, session: session || null, opened: false, duration: 0, untracked: true }); return; }
      this.o.clearTimeout(s.timer); this.map.delete(k);
      this.emit('stop', Object.assign(this.pub(s), { duration: now - s.since }));
    }
  }
  fire(s) {
    if (![...this.map.values()].includes(s)) return; s.timer = null;
    if (this.o.isPaused()) { this.emit('suppressed', this.pub(s)); return; }
    s.opened = true;
    this.emit('open', this.pub(s));
  }
  checkIdle() {
    const now = this.o.now();
    for (const [k, s] of this.map) if (now - s.last > this.o.idleMs) { this.o.clearTimeout(s.timer); this.map.delete(k); this.emit('idle', this.pub(s)); }
  }
  pub(s) { return { tool: s.tool, session: s.session, state: s.state, since: s.since, opened: s.opened }; }
  dispose() { this.o.clearInterval(this.health); for (const s of this.map.values()) this.o.clearTimeout(s.timer); this.map.clear(); }
}
module.exports = { Sessions };
