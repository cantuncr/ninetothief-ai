// Integration installers for AI coding tools. Used by the companion app (tray + settings), the VS Code extension and
// the CLI (`ninetothief integrate <tool>|--all`, `ninetothief unintegrate <tool>`).
//
//   const A = require('./adapters'); const ctx = A.context({ home });
//   A.list(ctx)                     -> [{id, name, beta, detected, integrated, ...}]
//   A.plan(ctx, id)                 -> {id, changes:[{file, before, after, diff}], notes}   (nothing written)
//   A.install(ctx, id, {confirm})   -> writes after confirm(plan) resolves true
//   A.uninstall(ctx, id, {confirm}) -> restores byte-identical if untouched since, else removes exactly our entries
'use strict';
const fs = require('fs'), path = require('path');
const L = require('./lib');
const TOOLS = require('./tools');

const byId = id => { const t = TOOLS.find(x => x.id === id || (x.aliases || []).includes(id)); if (!t) throw new Error(`unknown tool "${id}". Known: ${TOOLS.map(x => x.id).join(', ')}`); return t; };

function status(ctx, t, st) {
  st = st || L.loadState(ctx);
  let detected = false, where = null;
  try { const d = t.detect(ctx); detected = !!d; where = typeof d === 'string' ? d : null; } catch (e) { }
  const rec = st.tools[t.id];
  let integrated = false;
  if (rec) integrated = rec.files.some(f => { const x = L.read(f.file); return x != null && (x.includes(L.MARK)); });
  // a new target appeared since (e.g. another Claude profile dir): not fully connected, so setup offers it again
  if (integrated) try { if (t.targets(ctx).some(g => !rec.files.some(f => f.file === g.file))) integrated = false; } catch (e) { }
  return { id: t.id, name: t.name, beta: t.beta || null, events: t.events, docs: t.docs, detected, where, integrated, notes: t.notes || null, manual: !!t.manual };
}
function list(ctx) { const st = L.loadState(ctx); return TOOLS.map(t => status(ctx, t, st)); }

function plan(ctx, id) {
  const t = byId(id);
  const targets = t.targets(ctx);
  const changes = [];
  for (const g of targets) {
    const before = L.read(g.file);
    const after = g.apply(before); // may throw EPARSE / ECONFLICT: surfaced to the user, nothing written
    if (after !== before) changes.push({ file: g.file, before, after, mode: g.mode, diff: L.lineDiff(before || '', after) });
  }
  return { id: t.id, name: t.name, changes, notes: t.afterInstall ? t.afterInstall(ctx) : null };
}

async function install(ctx, id, o = {}) {
  const t = byId(id), p = plan(ctx, id);
  if (!p.changes.length) return { id: t.id, changed: false, notes: p.notes };
  if (o.confirm && !(await o.confirm(p))) return { id: t.id, changed: false, cancelled: true };
  L.installNotify(ctx, o.runtime);
  const st = L.loadState(ctx), rec = st.tools[t.id] || { files: [] };
  for (const c of p.changes) {
    let fr = rec.files.find(f => f.file === c.file);
    if (!fr) { // first time we touch this file: remember how it was
      fr = { file: c.file, existed: c.before != null, dirs: [] };
      if (c.before != null) { fs.writeFileSync(c.file + L.BAK, c.before); fr.backup = c.file + L.BAK; }
      else st.dirs = (st.dirs || []).concat(L.mkdirp(path.dirname(c.file))); // folders we created (shared by all tools)
      rec.files.push(fr);
    }
    fs.mkdirSync(path.dirname(c.file), { recursive: true });
    fs.writeFileSync(c.file, c.after, c.mode ? { mode: c.mode } : undefined);
    if (c.mode) try { fs.chmodSync(c.file, c.mode); } catch (e) { }
    fr.hash = L.sha(c.after);
  }
  rec.at = Date.now(); st.tools[t.id] = rec; L.saveState(ctx, st);
  return { id: t.id, changed: true, files: p.changes.map(c => c.file), notes: p.notes };
}

// what uninstall would do, per file
function unplan(ctx, id) {
  const t = byId(id), st = L.loadState(ctx), rec = st.tools[t.id];
  const files = new Map();
  for (const g of t.targets(ctx)) files.set(g.file, { g });
  if (rec) for (const f of rec.files) files.set(f.file, Object.assign(files.get(f.file) || {}, { rec: f }));
  const changes = [];
  for (const [file, { g, rec: fr }] of files) {
    const cur = L.read(file); if (cur == null) continue;
    let after;
    if (fr && fr.hash === L.sha(cur)) after = fr.existed ? L.read(fr.backup) : null; // untouched since: exact restore
    else if (g) after = g.remove(cur);                                               // edited since: surgical removal
    else continue;
    if (after === undefined) continue;
    if (after !== cur) changes.push({ file, before: cur, after, diff: after == null ? `(delete ${file})` : L.lineDiff(cur, after), rec: fr });
  }
  return { id: t.id, name: t.name, changes };
}
async function uninstall(ctx, id, o = {}) {
  const t = byId(id), p = unplan(ctx, id);
  if (o.confirm && p.changes.length && !(await o.confirm(p))) return { id: t.id, changed: false, cancelled: true };
  for (const c of p.changes) {
    if (c.after == null) fs.rmSync(c.file, { force: true }); else fs.writeFileSync(c.file, c.after);
  }
  const st = L.loadState(ctx), rec = st.tools[t.id];
  if (rec) {
    for (const f of rec.files) if (f.backup) fs.rmSync(f.backup, { force: true });
    delete st.tools[t.id];
  }
  // remove folders we created once they are empty (deepest first); a folder still used by another tool stays
  st.dirs = (st.dirs || []).sort((a, b) => b.length - a.length).filter(d => { try { fs.rmdirSync(d); return false; } catch (e) { return L.exists(d); } });
  L.saveState(ctx, st);
  return { id: t.id, changed: p.changes.length > 0, files: p.changes.map(c => c.file) };
}

module.exports = { TOOLS, context: L.context, list, status: (ctx, id) => status(ctx, byId(id)), plan, unplan, install, uninstall, installNotify: L.installNotify, lineDiff: L.lineDiff };
