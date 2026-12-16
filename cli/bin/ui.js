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
// ---- pixel art with half blocks (▀ = top pixel in fg, bottom pixel in bg); 24-bit when the terminal says so, else 256
const to256 = (r, g, b) => { const q = v => v < 48 ? 0 : v < 115 ? 1 : Math.min(5, Math.round((v - 35) / 40)); const gr = Math.round((r + g + b) / 3); if (Math.max(r, g, b) - Math.min(r, g, b) < 14 && gr > 4 && gr < 247) return 232 + Math.min(23, Math.round((gr - 8) / 10)); return 16 + 36 * q(r) + 6 * q(g) + q(b); };
const fgc = ([r, g, b]) => truecolor ? `38;2;${r};${g};${b}` : `38;5;${to256(r, g, b)}`;
const bgc = ([r, g, b]) => truecolor ? `48;2;${r};${g};${b}` : `48;5;${to256(r, g, b)}`;
function pixels(img) {
  const d = Buffer.from(img.d, 'base64'), at = (x, y) => { const i = (y * img.w + x) * 4; return d[i + 3] > 110 ? [d[i], d[i + 1], d[i + 2]] : null; };
  const lines = [];
  for (let y = 0; y < img.h; y += 2) {
    let l = '';
    for (let x = 0; x < img.w; x++) {
      const t = at(x, y), b = y + 1 < img.h ? at(x, y + 1) : null;
      l += t && b ? `\x1b[${fgc(t)};${bgc(b)}m▀\x1b[0m` : t ? `\x1b[${fgc(t)}m▀\x1b[0m` : b ? `\x1b[${fgc(b)}m▄\x1b[0m` : ' ';
    }
    lines.push(l);
  }
  return lines;
}
// put blocks of lines side by side, bottom-aligned, gap columns between
function beside(blocks, gap = 2) {
  const h = Math.max(...blocks.map(b => b.length)), ws = blocks.map(b => Math.max(...b.map(width)));
  const out = [];
  for (let i = 0; i < h; i++) out.push(blocks.map((b, k) => pad(b[i - (h - b.length)] || '', ws[k])).join(' '.repeat(gap)).replace(/\s+$/, ''));
  return out;
}
module.exports = { C, width, pad, wrap, box, cols, tilde, color, pixels, beside };
