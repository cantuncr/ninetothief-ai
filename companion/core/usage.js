// Opt-in usage summary from the AI tools' own local logs (off by default, Settings / panel switch).
// What is read: only numeric fields, timestamps, the model id and the working folder, pulled out with patterns that
// match JSON keys. Message text is never parsed, kept or sent; nothing leaves this computer.
//   Claude Code: <config dir>/projects/*/*.jsonl  → per reply: usage.{input,output,cache_*}_tokens, model, cwd, timestamp
//   Codex:       ~/.codex/sessions/**/rollout-*.jsonl → token_count events: total_token_usage + rate_limits (real limits)
'use strict';
const fs = require('fs'), path = require('path'), readline = require('readline');

const DAY = 864e5, H5 = 5 * 3600e3, WEEK = 7 * DAY;
const num = (line, key) => { const m = line.match(new RegExp('(?<!\\\\)"' + key + '":(\\d+(?:\\.\\d+)?)')); return m ? +m[1] : 0; };
const str = (line, key) => { const m = line.match(new RegExp('(?<!\\\\)"' + key + '":"([^"\\\\]{0,300})"')); return m ? m[1] : ''; };
const cache = new Map(); // file -> { size, mtime, rows }

function claudeDirs(home, env) {
  const ds = [env.CLAUDE_CONFIG_DIR, path.join(home, '.claude')].filter(Boolean);
  try { for (const n of fs.readdirSync(home)) if (/^\.claude-[\w.-]+$/.test(n)) ds.push(path.join(home, n)); } catch (e) { }
  return [...new Set(ds.map(d => path.resolve(d)))].filter(d => fs.existsSync(path.join(d, 'projects')));
}
function recentFiles(dir, re, since, depth = 4, out = []) {
  let es; try { es = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { return out; }
  for (const e of es) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth > 0) recentFiles(p, re, since, depth - 1, out);
    else if (e.isFile() && re.test(e.name)) { try { const s = fs.statSync(p); if (s.mtimeMs >= since) out.push({ p, s }); } catch (x) { } }
  }
  return out;
}
async function scan(p, s, pick) {
  const c = cache.get(p); if (c && c.size === s.size && c.mtime === s.mtimeMs) return c.rows;
  const rows = [];
  const rl = readline.createInterface({ input: fs.createReadStream(p, { encoding: 'utf8' }), crlfDelay: Infinity });
  for await (const line of rl) { const r = pick(line); if (r) rows.push(r); }
  cache.set(p, { size: s.size, mtime: s.mtimeMs, rows }); return rows;
}
const project = cwd => cwd ? path.basename(cwd.replace(/[\\/]+$/, '')) : '?';

async function claude(home, env, now) {
  const seen = new Set(), rows = [];
  for (const d of claudeDirs(home, env)) for (const { p, s } of recentFiles(path.join(d, 'projects'), /\.jsonl$/, now - WEEK, 3)) {
    const r = await scan(p, s, line => {
      if (line.indexOf('"usage":{') < 0 || line.indexOf('"type":"assistant"') < 0) return null;
      const at = Date.parse(str(line, 'timestamp')); if (!at) return null;
      const id = str(line, 'id') + '|' + str(line, 'requestId');
      return { id, at, model: str(line, 'model'), project: project(str(line, 'cwd')),
        input: num(line, 'input_tokens'), output: num(line, 'output_tokens'), cacheW: num(line, 'cache_creation_input_tokens'), cacheR: num(line, 'cache_read_input_tokens') };
    });
    for (const x of r) if (!seen.has(x.id)) { seen.add(x.id); rows.push(x); } // streamed replies repeat the same message
  }
  return rows;
}
async function codex(home, env, now) {
  const dir = path.join(env.CODEX_HOME || path.join(home, '.codex'), 'sessions');
  const rows = []; let limits = null, limitsAt = 0;
  for (const { p, s } of recentFiles(dir, /^rollout-.*\.jsonl$/, now - WEEK, 4)) {
    let cwd = '';
    const r = await scan(p, s, line => {
      if (line.indexOf('"session_meta"') >= 0) { cwd = str(line, 'cwd'); return null; }
      if (line.indexOf('"token_count"') < 0) return null;
      const at = Date.parse(str(line, 'timestamp')) || s.mtimeMs;
      const lim = line.indexOf('"rate_limits"') >= 0 ? {
        primary: { used: num(line.slice(line.indexOf('"primary"')), 'used_percent'), window: num(line.slice(line.indexOf('"primary"')), 'window_minutes'), resetsIn: num(line.slice(line.indexOf('"primary"')), 'resets_in_seconds') },
        secondary: line.indexOf('"secondary"') >= 0 ? { used: num(line.slice(line.indexOf('"secondary"')), 'used_percent'), window: num(line.slice(line.indexOf('"secondary"')), 'window_minutes'), resetsIn: num(line.slice(line.indexOf('"secondary"')), 'resets_in_seconds') } : null,
      } : null;
      const tot = line.indexOf('"total_token_usage"') >= 0 ? line.slice(line.indexOf('"total_token_usage"')) : '';
      return { at, project: project(cwd), total: tot ? num(tot, 'total_tokens') : 0, output: tot ? num(tot, 'output_tokens') : 0, lim };
    });
    // totals are cumulative per session: keep the last one; rate limits: the newest seen anywhere
    let last = null; for (const x of r) { if (x.total) last = x; if (x.lim && x.at > limitsAt) { limits = x.lim; limitsAt = x.at; } }
    if (last) rows.push(last);
  }
  return { rows, limits: limits ? Object.assign(limits, { at: limitsAt }) : null };
}

function sum(rows, f) { return rows.reduce((n, r) => n + f(r), 0); }
async function summary({ home, env = process.env, now = Date.now() }) {
  const c = await claude(home, env, now), x = await codex(home, env, now);
  const tok = r => r.input + r.output + r.cacheW; // what counts toward limits most; cache reads are cheap and huge
  const since = t => c.filter(r => r.at >= now - t);
  // Claude's 5-hour block starts with the first reply after a gap of 5 h (same idea as Anthropic's rolling window)
  let blockStart = 0; for (const r of c.slice().sort((a, b) => a.at - b.at)) if (!blockStart || r.at - blockStart >= H5) blockStart = r.at;
  const inBlock = blockStart && now - blockStart < H5 ? c.filter(r => r.at >= blockStart) : [];
  const byProject = {}; for (const r of since(WEEK)) { const p = byProject[r.project] = byProject[r.project] || { project: r.project, claude: 0, codex: 0 }; p.claude += tok(r); }
  for (const r of x.rows) if (r.at >= now - WEEK) { const p = byProject[r.project] = byProject[r.project] || { project: r.project, claude: 0, codex: 0 }; p.codex += r.total; }
  const models = {}; for (const r of since(WEEK)) { if (!r.model || r.model[0] === '<') continue; const m = r.model.replace(/^claude-/, ''); models[m] = (models[m] || 0) + tok(r); }
  return {
    claude: c.length ? {
      block: { tokens: sum(inBlock, tok), output: sum(inBlock, r => r.output), replies: inBlock.length, resetAt: inBlock.length ? blockStart + H5 : 0 },
      today: sum(c.filter(r => new Date(r.at).toDateString() === new Date(now).toDateString()), tok),
      week: sum(since(WEEK), tok), models,
    } : null,
    codex: x.rows.length || x.limits ? { week: sum(x.rows.filter(r => r.at >= now - WEEK), r => r.total), limits: x.limits } : null,
    projects: Object.values(byProject).sort((a, b) => (b.claude + b.codex) - (a.claude + a.codex)).slice(0, 6),
    at: now,
  };
}
module.exports = { summary };
