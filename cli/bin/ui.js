// Small terminal styling kit for the CLI: brand colours, boxes, aligned rows. No dependencies.
// Colours only on a real terminal (and never with NO_COLOR); everything degrades to plain text.
'use strict';
const os = require('os');
const tty = !!process.stderr.isTTY, color = tty && !process.env.NO_COLOR && process.env.TERM !== 'dumb';
const truecolor = color && /truecolor|24bit/i.test(process.env.COLORTERM || '');
const rgb = (r, g, b, fb) => s => !color ? s : truecolor ? `\x1b[38;2;${r};${g};${b}m${s}\x1b[39m` : `\x1b[${fb}m${s}\x1b[39m`;
const sgr = (on, off) => s => color ? `\x1b[${on}m${s}\x1b[${off}m` : s;
const C = {
  red: rgb(226, 50, 31, 91), gold: rgb(255, 210, 62, 93), cream: rgb(244, 234, 214, 97), green: rgb(76, 200, 110, 92), blue: rgb(120, 180, 255, 94),
  dim: sgr(2, 22), bold: sgr(1, 22), inv: s => color ? `\x1b[1;30;43m${s}\x1b[0m` : s,
};
const ANSI = /\x1b\[[0-9;]*m/g;
// display width: strip colour codes; wide chars (emoji, CJK) count 2
function width(s) {
  let w = 0;
  for (const ch of String(s).replace(ANSI, '')) { const c = ch.codePointAt(0); if (c === 0xfe0f || c === 0x200d) continue; w += (c >= 0x1100 && (c <= 0x115f || (c >= 0x2e80 && c <= 0xa4cf) || (c >= 0xac00 && c <= 0xd7a3) || (c >= 0xf900 && c <= 0xfaff) || (c >= 0xff00 && c <= 0xff60) || (c >= 0x1f300 && c <= 0x1faff))) ? 2 : 1; }
  return w;
}
const pad = (s, n) => s + ' '.repeat(Math.max(0, n - width(s)));
const cols = () => Math.max(50, Math.min(process.stderr.columns || 80, 84));
// word-wrap plain text to n columns
function wrap(text, n) {
  const out = []; let line = '';
  for (const word of String(text).split(/\s+/).filter(Boolean)) { if (line && width(line + ' ' + word) > n) { out.push(line); line = word; } else line = line ? line + ' ' + word : word; }
  if (line) out.push(line); return out;
}
// ╭─ title ─────╮ box; lines may contain colour codes
function box(lines, o = {}) {
  const inner = Math.max(o.min || 0, ...lines.map(width), o.title ? width(o.title) + 2 : 0), paint = o.color || C.gold, t = o.title ? ` ${o.title} ` : '';
  const top = paint('╭─') + (t ? C.bold(t) : '') + paint('─'.repeat(Math.max(0, inner + 1 - width(t))) + '╮');
  return ['  ' + top, ...lines.map(l => '  ' + paint('│') + ' ' + pad(l, inner) + ' ' + paint('│')), '  ' + paint('╰' + '─'.repeat(inner + 2) + '╯')].join('\n');
}
const home = os.homedir();
const tilde = p => p && home && p.startsWith(home) ? '~' + p.slice(home.length) : p;
module.exports = { C, width, pad, wrap, box, cols, tilde, color };
