// EXPERIMENTAL (macOS, JXA): polls the Claude / ChatGPT / Perplexity desktop apps for a "Stop" button via
// System Events. Needs Accessibility permission for the companion app. Prints "<App> 1|0" on stdout.
// Only button names/descriptions are compared against STOP; no other UI text is read or printed.
ObjC.import('Foundation');
const SE = Application('System Events');
const APPS = ['Claude', 'ChatGPT', 'Perplexity'];
const STOP = /^(stop|stop generating|stop response|stop streaming|durdur|yanıtı durdur)$/i;
const last = {};
function out(s) { $.NSFileHandle.fileHandleWithStandardOutput.writeData($(s + '\n').dataUsingEncoding($.NSUTF8StringEncoding)); }
function hasStop(name) {
  try {
    const p = SE.processes.byName(name); if (!p.exists()) return false;
    const w = p.windows; if (!w.length) return false;
    const btns = w[0].entireContents().filter(e => { try { return e.role() === 'AXButton'; } catch (x) { return false; } });
    for (const b of btns) { let n = ''; try { n = b.description() || b.name() || ''; } catch (x) { } if (STOP.test(String(n).trim())) return true; }
  } catch (e) { }
  return false;
}
function run() {
  while (true) {
    for (const a of APPS) { const v = hasStop(a) ? 1 : 0; if (last[a] !== v) { last[a] = v; out(a + ' ' + v); } }
    delay(1.5);
  }
}
