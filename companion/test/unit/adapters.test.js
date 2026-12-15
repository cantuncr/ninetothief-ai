// Every adapter: install into a fake HOME that already has the user's own hooks, check the merge (valid JSON/YAML,
// user entries kept, ours marked, idempotent), then uninstall and check the tree is byte-identical to before.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), os = require('os'), crypto = require('crypto'), { execFileSync } = require('child_process');
const YAML = require('yaml');
const A = require('../../adapters');
const { fakeHome } = require('./helpers');

function snapshot(root) { // path -> sha (files) / 'dir' ; skips our own state dir ~/.ntt
  const out = {};
  (function walk(d) {
    for (const n of fs.readdirSync(d)) {
      const p = path.join(d, n), rel = path.relative(root, p);
      if (rel === '.ntt') continue;
      const st = fs.lstatSync(p);
      if (st.isDirectory()) { out[rel] = 'dir'; walk(p); } else out[rel] = crypto.createHash('sha256').update(fs.readFileSync(p)).digest('hex') + ':' + (st.mode & 0o777).toString(8);
    }
  })(root);
  return out;
}
const w = (f, s) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, s); };

// pre-existing user config per tool (odd indentation on purpose, user hooks on the same events)
function seed(h) {
  const userCmd = 'echo user-hook';
  w(path.join(h, '.claude', 'settings.json'), JSON.stringify({ model: 'opus', hooks: { Stop: [{ hooks: [{ type: 'command', command: userCmd }] }], PreToolUse: [{ matcher: 'Bash', hooks: [{ type: 'command', command: 'lint' }] }] } }, null, 4) + '\n');
  w(path.join(h, '.copilot', 'hooks', 'mine.json'), JSON.stringify({ version: 1, hooks: { agentStop: [{ type: 'command', bash: userCmd }] } }, null, 2));
  w(path.join(h, '.cursor', 'hooks.json'), JSON.stringify({ version: 1, hooks: { stop: [{ command: userCmd }], afterFileEdit: [{ command: 'fmt' }] } }, null, 2) + '\n');
  w(path.join(h, '.codex', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: userCmd, timeout: 30 }] }] } }, null, 2) + '\n');
  w(path.join(h, '.codex', 'config.toml'), 'model = "gpt-5"\n');
  w(path.join(h, '.gemini', 'settings.json'), JSON.stringify({ theme: 'Dracula', hooks: { AfterAgent: [{ matcher: '*', hooks: [{ name: 'mine', type: 'command', command: userCmd }] }] } }, null, 2) + '\n');
  w(path.join(h, '.gemini', 'config', 'hooks.json'), JSON.stringify({ 'my-guard': { PreToolUse: [{ matcher: 'run_command', hooks: [{ type: 'command', command: 'guard' }] }], Stop: [{ type: 'command', command: userCmd }] } }, null, 2) + '\n');
  w(path.join(h, '.config', 'devin', 'config.json'), JSON.stringify({ read_config_from: { claude: true }, hooks: { Stop: [{ matcher: '', hooks: [{ type: 'command', command: userCmd }] }] } }, null, 2) + '\n');
  w(path.join(h, '.codeium', 'windsurf', 'hooks.json'), JSON.stringify({ hooks: { post_cascade_response: [{ command: userCmd }] } }, null, 2) + '\n');
  w(path.join(h, '.kiro', 'hooks', 'mine.json'), JSON.stringify({ version: 'v1', hooks: [{ name: 'mine', trigger: 'Stop', action: { type: 'command', command: userCmd } }] }, null, 2));
  w(path.join(h, '.junie', 'config.json'), JSON.stringify({ hooks: { UserPromptSubmit: [{ hooks: [{ type: 'command', command: userCmd }] }] } }, null, 2) + '\n');
  w(path.join(h, '.agents', 'plugins', 'other', 'hooks', 'hooks.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: userCmd }] }] } }));
  w(path.join(h, '.config', 'opencode', 'plugins', 'mine.js'), 'export default {}\n');
  w(path.join(h, '.config', 'amp', 'plugins', 'mine.ts'), 'export default function () {}\n');
  w(path.join(h, 'Documents', 'Cline', 'Hooks', 'TaskStart'), '#!/bin/sh\necho \'{"cancel":false}\'\n');
  w(path.join(h, '.aider.conf.yml'), '# my aider config (user-hook)\nmodel: sonnet\nauto-commits: false\n');
}

const userKept = { claude: '.claude/settings.json', cursor: '.cursor/hooks.json', codex: '.codex/hooks.json', gemini: '.gemini/settings.json', antigravity: '.gemini/config/hooks.json', devin: '.config/devin/config.json', windsurf: '.codeium/windsurf/hooks.json', junie: '.junie/config.json', aider: '.aider.conf.yml' };

function validate(file, text) {
  if (/\.ya?ml$/.test(file)) return YAML.parse(text);
  if (/\.json$/.test(file)) return JSON.parse(text);
  if (/\.(js|ts)$/.test(file)) { // syntax check with node (type stripping for .ts)
    const tmp = path.join(os.tmpdir(), 'ntt-check-' + process.pid + path.extname(file).replace('.js', '.mjs').replace('.ts', '.mts'));
    fs.writeFileSync(tmp, text); try { execFileSync(process.execPath, ['--check', tmp], { stdio: 'pipe' }); } finally { fs.rmSync(tmp, { force: true }); }
    return true;
  }
  if (text.startsWith('#!/bin/sh')) { execFileSync('sh', ['-n', '-c', text]); return true; }
  throw new Error('unknown file type ' + file);
}

for (const tool of A.TOOLS) {
  test(`adapter ${tool.id}: install merges, uninstall restores byte-identical`, async () => {
    const h = fakeHome('adapters-' + tool.id); seed(h);
    const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt') } });
    const before = snapshot(h);
    let shown = null;
    const r = await A.install(ctx, tool.id, { confirm: async p => { shown = p; return true; } });
    assert.ok(r.changed, 'install changed something');
    assert.ok(shown.changes.every(c => typeof c.diff === 'string' && c.diff.includes('+ ')), 'diff shown');
    for (const f of r.files) {
      const txt = fs.readFileSync(f, 'utf8');
      validate(f, txt);
      assert.ok(txt.includes('ntt-notify'), 'our entry is marked: ' + f);
      assert.ok(!txt.includes(h + '/.ntt/bin/ntt-notify') || txt.includes(path.join(h, '.ntt', 'bin', 'ntt-notify')), 'uses fake home');
    }
    if (userKept[tool.id]) {
      const txt = fs.readFileSync(path.join(h, userKept[tool.id]), 'utf8');
      assert.ok(txt.includes('user-hook'), 'user hook kept'); assert.ok(fs.existsSync(path.join(h, userKept[tool.id]) + '.ntt.bak'), 'backup written');
    }
    assert.ok(fs.existsSync(path.join(h, '.ntt', 'bin', 'ntt-notify.js')), 'notify installed');
    assert.ok(A.status(ctx, tool.id).integrated, 'status says integrated');
    // idempotent
    const again = await A.install(ctx, tool.id, { confirm: async () => true });
    assert.strictEqual(again.changed, false, 'second install changes nothing');
    // uninstall -> byte-identical
    const u = await A.uninstall(ctx, tool.id, { confirm: async () => true });
    assert.ok(u.changed);
    assert.deepStrictEqual(snapshot(h), before, 'tree restored byte-identical');
    assert.ok(!A.status(ctx, tool.id).integrated);
  });
}

test('edited after install: uninstall removes exactly our entries and keeps the user edit', async () => {
  const h = fakeHome('adapters-edited'); seed(h);
  const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt') } });
  const f = path.join(h, '.claude', 'settings.json'), orig = JSON.parse(fs.readFileSync(f, 'utf8'));
  await A.install(ctx, 'claude', { confirm: async () => true });
  const o = JSON.parse(fs.readFileSync(f, 'utf8')); o.hooks.Stop.push({ hooks: [{ type: 'command', command: 'added-later' }] }); o.theme = 'dark';
  fs.writeFileSync(f, JSON.stringify(o, null, 4) + '\n');
  await A.uninstall(ctx, 'claude', { confirm: async () => true });
  const after = JSON.parse(fs.readFileSync(f, 'utf8'));
  assert.ok(!JSON.stringify(after).includes('ntt-notify'));
  assert.strictEqual(after.theme, 'dark');
  assert.deepStrictEqual(after.hooks.PreToolUse, orig.hooks.PreToolUse);
  assert.deepStrictEqual(after.hooks.Stop.map(g => g.hooks[0].command), ['echo user-hook', 'added-later']);
  assert.ok(!after.hooks.UserPromptSubmit && !after.hooks.Notification && !after.hooks.StopFailure);
});

test('fresh machine: files and folders we create are removed again', async () => {
  const h = fakeHome('adapters-fresh');
  const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt') } });
  const before = snapshot(h);
  for (const t of A.TOOLS) await A.install(ctx, t.id, { confirm: async () => true });
  assert.ok(fs.existsSync(path.join(h, '.cursor', 'hooks.json')));
  for (const t of A.TOOLS) await A.uninstall(ctx, t.id, { confirm: async () => true });
  assert.deepStrictEqual(snapshot(h), before);
});

test('declined confirm writes nothing; conflicts and bad JSON are refused', async () => {
  const h = fakeHome('adapters-refuse'); seed(h);
  const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt') } });
  const before = snapshot(h);
  const r = await A.install(ctx, 'cursor', { confirm: async () => false });
  assert.ok(r.cancelled); assert.deepStrictEqual(snapshot(h), before);
  fs.appendFileSync(path.join(h, '.aider.conf.yml'), 'notifications: true\n');
  assert.throws(() => A.plan(ctx, 'aider'), /already sets notifications/);
  fs.writeFileSync(path.join(h, '.codex', 'hooks.json'), '{ // comment\n}');
  assert.throws(() => A.plan(ctx, 'codex'), /not plain JSON/);
  fs.writeFileSync(path.join(h, 'Documents', 'Cline', 'Hooks', 'TaskComplete'), '#!/bin/sh\necho mine\n');
  assert.throws(() => A.plan(ctx, 'cline'), /not ours/);
});

test('hook commands really run ntt-notify (Cline script + Claude command, through sh)', async () => {
  const h = fakeHome('adapters-run');
  const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt') } });
  await A.install(ctx, 'cline', { confirm: async () => true });
  const out = execFileSync(path.join(h, 'Documents', 'Cline', 'Hooks', 'UserPromptSubmit'), { input: '{"userPromptSubmit":{"prompt":"SECRET"}}', env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt'), NTT_PORT: '9799' } }).toString();
  assert.strictEqual(out.trim(), '{"cancel":false}');
  await A.install(ctx, 'gemini', { confirm: async () => true });
  const g = JSON.parse(fs.readFileSync(path.join(h, '.gemini', 'settings.json'), 'utf8'));
  const res = execFileSync('sh', ['-c', g.hooks.BeforeAgent[0].hooks[0].command], { input: '{"prompt":"SECRET"}', env: { HOME: h, PATH: '/usr/bin:/bin', NTT_HOME: path.join(h, '.ntt'), NTT_PORT: '9799' } }).toString();
  assert.strictEqual(res.trim(), '{}', 'gemini gets valid JSON on stdout, even with a minimal PATH (baked runtime)');
});

test('Windows flavour: commands use the .cmd wrapper with double quotes, files stay valid', async () => {
  const h = fakeHome('adapters-win'); seed(h);
  const ctx = A.context({ home: h, platform: 'win32', env: { HOME: h, PATH: process.env.PATH, NTT_HOME: path.join(h, '.ntt'), APPDATA: path.join(h, 'AppData', 'Roaming') } });
  const before = snapshot(h);
  for (const t of A.TOOLS) {
    if (t.id === 'cline') { assert.deepStrictEqual(t.targets(ctx), []); continue; }
    const p = A.plan(ctx, t.id);
    for (const c of p.changes) { validate(c.file, c.after); if (/plugin\.json$/.test(c.file)) continue; assert.ok(c.after.includes('ntt-notify.cmd'), t.id); assert.ok(!/'[^']*ntt-notify\.cmd'/.test(c.after), t.id + ' no single quotes'); }
  }
  const cp = JSON.parse(A.plan(ctx, 'copilot').changes[0].after).hooks.userPromptSubmitted[0];
  assert.ok(cp.powershell.startsWith('& "') && !('bash' in cp));
  assert.deepStrictEqual(snapshot(h), before, 'plan writes nothing');
});

test('opencode (v1 + v2 API) and Amp plugin files load and send start/stop/wait', async () => {
  const http = require('http'), { pathToFileURL } = require('url');
  const h = fakeHome('adapters-plugins'), nttHome = path.join(h, '.ntt');
  const ctx = A.context({ home: h, env: { HOME: h, PATH: process.env.PATH, NTT_HOME: nttHome } });
  await A.install(ctx, 'opencode', { confirm: async () => true }); await A.install(ctx, 'amp', { confirm: async () => true });
  const got = []; const srv = http.createServer((q, r) => { let b = ''; q.on('data', d => b += d); q.on('end', () => { const o = JSON.parse(b); got.push(o.tool + ':' + o.event); r.writeHead(204); r.end(); }); });
  await new Promise(r => srv.listen(9781, '127.0.0.1', r));
  fs.writeFileSync(path.join(nttHome, 'companion.json'), JSON.stringify({ port: 9781, token: 'p'.repeat(32) }));
  const env0 = process.env.NTT_HOME; process.env.NTT_HOME = nttHome; // the plugins spawn ntt-notify with the host's env
  const oc = (await import(pathToFileURL(path.join(h, '.config', 'opencode', 'plugins', 'ntt-notify.js')).href)).default;
  // v2: ctx.event.subscribe() async iterator
  const evs = [{ type: 'session.execution.started' }, { type: 'message.updated', properties: { text: 'SECRET' } }, { type: 'permission.asked' }, { type: 'session.idle' }];
  const stop = oc.setup({ event: { subscribe: () => (async function* () { for (const e of evs) yield e; })() } });
  // v1: server().event
  const v1 = await oc.server(); await v1.event({ event: { type: 'session.status', properties: { status: { type: 'busy' } } } });
  const amp = (await import(pathToFileURL(path.join(h, '.config', 'amp', 'plugins', 'ntt-notify.ts')).href)).default;
  const on = {}; amp({ on: (n, f) => { on[n] = f; } }); await on['agent.start']({}, {}); await on['agent.end']({ status: 'done' }, {});
  for (let i = 0; i < 60 && got.length < 6; i++) await new Promise(r => setTimeout(r, 100));
  srv.close(); if (typeof stop === 'function') stop();
  if (env0 === undefined) delete process.env.NTT_HOME; else process.env.NTT_HOME = env0;
  assert.deepStrictEqual(got.sort(), ['amp:start', 'amp:stop', 'opencode:start', 'opencode:start', 'opencode:stop', 'opencode:wait']);
});
