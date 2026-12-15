// Session tracker: debounce, several tools at once, wait, pause, idle, Claude-hook mirror merge.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const { Sessions } = require('../../core/sessions');

function harness(o = {}) {
  let now = 1e6; const timers = [];
  const s = new Sessions(Object.assign({ debounceMs: 12000, idleMs: 30 * 60000, now: () => now,
    setTimeout: (f, ms) => { const t = { f, at: now + ms }; timers.push(t); return t; }, clearTimeout: t => { if (t) t.f = null; },
    setInterval: () => null, clearInterval: () => { } }, o));
  const ev = []; for (const k of ['open', 'start', 'stop', 'wait', 'idle', 'suppressed', 'resume']) s.on(k, x => ev.push([k, x.tool, x]));
  const tick = ms => { now += ms; for (const t of timers.slice()) if (t.f && t.at <= now) { const f = t.f; t.f = null; f(); } };
  return { s, ev, tick, names: () => ev.map(e => e[0] + ':' + e[1]) };
}

test('short task never opens the game', () => {
  const h = harness(); h.s.handle({ tool: 'claude', event: 'start' }); h.tick(5000); h.s.handle({ tool: 'claude', event: 'stop' }); h.tick(20000);
  assert.deepStrictEqual(h.names(), ['start:claude', 'stop:claude']); assert.strictEqual(h.ev[1][2].opened, false);
});
test('long task opens after the debounce, stop reports opened', () => {
  const h = harness(); h.s.handle({ tool: 'codex', event: 'start' }); h.tick(11999); assert.deepStrictEqual(h.names(), ['start:codex']);
  h.tick(2); assert.deepStrictEqual(h.names(), ['start:codex', 'open:codex']);
  h.tick(60000); h.s.handle({ tool: 'codex', event: 'stop' });
  assert.strictEqual(h.ev[2][0], 'stop'); assert.strictEqual(h.ev[2][2].opened, true); assert.ok(h.ev[2][2].duration >= 72000);
});
test('several tools and sessions at once are tracked independently', () => {
  const h = harness();
  h.s.handle({ tool: 'claude', event: 'start', session: 'a' }); h.s.handle({ tool: 'claude', event: 'start', session: 'b' }); h.s.handle({ tool: 'gemini', event: 'start' });
  assert.strictEqual(h.s.active().length, 3);
  h.tick(13000); assert.strictEqual(h.names().filter(n => n.startsWith('open')).length, 3);
  h.s.handle({ tool: 'claude', event: 'stop', session: 'a' }); assert.strictEqual(h.s.active().length, 2);
});
test('repeated starts in a turn (Antigravity PreInvocation) do not restart the debounce', () => {
  const h = harness(); h.s.handle({ tool: 'antigravity', event: 'start' }); h.tick(6000); h.s.handle({ tool: 'antigravity', event: 'start' }); h.tick(6001);
  assert.deepStrictEqual(h.names(), ['start:antigravity', 'open:antigravity']);
});
test('wait = needs input, does not end the session; the game still opens; stop ends it', () => {
  const h = harness(); h.s.handle({ tool: 'claude', event: 'start' }); h.tick(3000); h.s.handle({ tool: 'claude', event: 'wait' });
  assert.strictEqual(h.s.active()[0].state, 'waiting'); h.tick(10000);
  assert.deepStrictEqual(h.names(), ['start:claude', 'wait:claude', 'open:claude']);
  h.s.handle({ tool: 'claude', event: 'stop' }); assert.strictEqual(h.s.active().length, 0);
});
test('pause suppresses opening', () => {
  let p = true; const h = harness({ isPaused: () => p }); h.s.handle({ tool: 'claude', event: 'start' }); h.tick(13000);
  assert.deepStrictEqual(h.names(), ['start:claude', 'suppressed:claude']);
});
test('a start with no stop for 30 min is marked idle', () => {
  const h = harness(); h.s.handle({ tool: 'kiro', event: 'start' }); h.tick(31 * 60000); h.s.checkIdle();
  assert.ok(h.names().includes('idle:kiro')); assert.strictEqual(h.s.active().length, 0);
});
test('Devin/Cursor running Claude hooks too: one session, named after the real tool', () => {
  const h = harness();
  h.s.handle({ tool: 'claude', event: 'start' }); h.tick(80); h.s.handle({ tool: 'devin', event: 'start' });
  assert.deepStrictEqual(h.s.active().map(x => x.tool), ['devin']);
  h.tick(20000); h.s.handle({ tool: 'claude', event: 'stop' }); h.tick(50); h.s.handle({ tool: 'devin', event: 'stop' });
  assert.deepStrictEqual(h.names().filter(n => !n.startsWith('start')), ['open:devin', 'stop:devin', 'stop:devin']);
  assert.strictEqual(h.ev[h.ev.length - 1][2].untracked, true); // the second copy is ignored by the app
  const h2 = harness(); h2.s.handle({ tool: 'cursor', event: 'start' }); h2.s.handle({ tool: 'claude', event: 'start' });
  assert.deepStrictEqual(h2.s.active().map(x => x.tool), ['cursor']);
});
