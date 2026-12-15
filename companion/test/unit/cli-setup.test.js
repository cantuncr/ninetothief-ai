// `ninetothief setup` / `integrate` / `uninstall --all` (tools/cli) in a fake HOME, without the companion app.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), { execFileSync, spawnSync } = require('child_process');
const { fakeHome } = require('./helpers');
const CLI = path.join(__dirname, '..', '..', '..', 'tools', 'cli', 'bin', 'ninetothief.js');
const env = h => ({ HOME: h, PATH: path.dirname(process.execPath) + ':/usr/bin:/bin', NINETOTHIEF_NO_OPEN: '1', NINETOTHIEF_HOME: path.join(h, '.ninetothief'), NTT_PORT: '9761' });
const seed = h => {
  fs.mkdirSync(path.join(h, '.claude'), { recursive: true }); fs.mkdirSync(path.join(h, '.cursor')); fs.mkdirSync(path.join(h, '.codex'));
  fs.writeFileSync(path.join(h, '.claude', 'settings.json'), JSON.stringify({ hooks: { Stop: [{ hooks: [{ type: 'command', command: 'say done' }] }] } }, null, 2) + '\n');
};
const read = f => fs.readFileSync(f, 'utf8');

test('setup --yes connects every tool found, works without the companion, uninstall --all restores the files', () => {
  const h = fakeHome('cli-yes'); seed(h);
  const before = read(path.join(h, '.claude', 'settings.json'));
  const r = spawnSync(process.execPath, [CLI, 'setup', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.match(r.stderr, /Found: 1\) Claude Code ✓, 2\) Cursor ✓ \(beta\), 3\) OpenAI Codex/);
  assert.match(r.stderr, /Codex skips new hooks until you trust them: run \/hooks/);
  assert.match(r.stderr, /Undo everything: {2}ninetothief uninstall --all/);
  for (const f of ['.claude/settings.json', '.cursor/hooks.json', '.codex/hooks.json']) assert.ok(read(path.join(h, f)).includes('ntt-notify'), f);
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('say done'));
  const fb = JSON.parse(read(path.join(h, '.ntt', 'fallback.json')));
  assert.deepStrictEqual(fb.argv, [process.execPath, CLI]);
  // no companion running: the installed Claude hook hands over to the CLI (which records the prompt and debounces)
  const hook = JSON.parse(read(path.join(h, '.claude', 'settings.json'))).hooks.UserPromptSubmit[0].hooks[0].command;
  execFileSync('sh', ['-c', hook], { input: '{"prompt":"SECRET_PROMPT"}', env: env(h) });
  let st = null; for (let i = 0; i < 40 && !st; i++) { try { st = JSON.parse(read(path.join(h, '.ninetothief', 'state.json'))); } catch (e) { execFileSync('sleep', ['0.05']); } }
  assert.ok(st && st.prompt && st.prompt.id, 'CLI fallback received the start (hook prompt)');
  assert.ok(!JSON.stringify(st).includes('SECRET'));
  const u = spawnSync(process.execPath, [CLI, 'uninstall', '--all', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.strictEqual(u.status, 0, u.stderr);
  assert.strictEqual(read(path.join(h, '.claude', 'settings.json')), before);
  assert.ok(!fs.existsSync(path.join(h, '.cursor', 'hooks.json')) && !fs.existsSync(path.join(h, '.codex', 'hooks.json')));
});

test('setup removes the older `hook install` entries (they would fire twice)', () => {
  const h = fakeHome('cli-legacy'); seed(h);
  spawnSync(process.execPath, [CLI, 'hook', 'install', '--yes'], { env: env(h) });
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('hook prompt'));
  const r = spawnSync(process.execPath, [CLI, 'setup', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.match(r.stderr, /older ninetothief Claude Code hooks found/);
  const s = read(path.join(h, '.claude', 'settings.json'));
  assert.ok(!s.includes('hook prompt') && s.includes('ntt-notify') && s.includes('say done'));
});

test('interactive: pick tools by number, confirm each diff, decline the companion', () => {
  const h = fakeHome('cli-tty'); seed(h);
  // a real pseudo-terminal (python pty), answers: "1 3", "y" (Claude diff), "y" (Codex diff), "n" (companion page)
  const py = `
import os, pty, sys, time
pid, fd = pty.fork()
if pid == 0:
    os.execve(sys.argv[1], [sys.argv[1], sys.argv[2], 'setup'], dict(os.environ))
out = b''
answers = [b'1 3\\n', b'y\\n', b'y\\n', b'n\\n']
prompts = [b'Connect all', b'Connect Claude Code', b'Connect OpenAI Codex', b'companion download page']
i = 0
t0 = time.time()
while time.time() - t0 < 20:
    try: d = os.read(fd, 4096)
    except OSError: break
    if not d: break
    out += d
    while i < len(prompts) and prompts[i] in out:
        os.write(fd, answers[i]); i += 1; prompts_seen = i
sys.stdout.write(out.decode('utf8', 'replace'))
`;
  const r = spawnSync('python3', ['-c', py, process.execPath, CLI], { env: env(h), encoding: 'utf8', timeout: 30000 });
  assert.match(r.stdout, /\+ .*ntt-notify/, 'diff was shown');
  assert.match(r.stdout, /How it works now/);
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('ntt-notify'));
  assert.ok(read(path.join(h, '.codex', 'hooks.json')).includes('ntt-notify'));
  assert.ok(!fs.existsSync(path.join(h, '.cursor', 'hooks.json')), 'Cursor (2) was not picked');
});
