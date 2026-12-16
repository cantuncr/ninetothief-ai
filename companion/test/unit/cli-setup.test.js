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
  assert.match(r.stderr, / 1  Claude Code/); assert.match(r.stderr, / 2  Cursor +beta/); assert.match(r.stderr, / 3  OpenAI Codex/);
  assert.match(r.stderr, /✓  Claude Code +\d hooks  ~\/\.claude\/settings\.json/);
  assert.match(r.stderr, /One more step: Codex skips new hooks until you trust them: run/);
  assert.match(r.stderr, /Undo everything +ninetothief uninstall --all/);
  assert.ok(!/\+ .*ntt-notify/.test(r.stderr), 'no raw diffs unless the user asks to review');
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

// drive the wizard in a real pseudo-terminal (python pty): answers[i] is typed once prompts[i] has appeared
function ptySetup(h, prompts, answers) {
  const py = `
import os, pty, sys, time, json
prompts = [p.encode() for p in json.loads(sys.argv[3])]
answers = [a.encode() + b'\\n' for a in json.loads(sys.argv[4])]
pid, fd = pty.fork()
if pid == 0:
    os.execve(sys.argv[1], [sys.argv[1], sys.argv[2], 'setup'], dict(os.environ))
out = b''
i = 0
t0 = time.time()
while time.time() - t0 < 20:
    try: d = os.read(fd, 4096)
    except OSError: break
    if not d: break
    out += d
    while i < len(prompts) and out.count(prompts[i]) > sum(1 for p in prompts[:i] if p == prompts[i]):
        time.sleep(.05); os.write(fd, answers[i]); i += 1
sys.stdout.write(out.decode('utf8', 'replace'))
`;
  return spawnSync('python3', ['-c', py, process.execPath, CLI, JSON.stringify(prompts), JSON.stringify(answers)], { env: Object.assign(env(h), { NO_COLOR: '1' }), encoding: 'utf8', timeout: 30000 });
}

test('interactive: pick tools by number connects them without asking again, decline the companion', () => {
  const h = fakeHome('cli-tty'); seed(h);
  const r = ptySetup(h, ['Connect all', 'download page'], ['1 3', 'n']);
  assert.ok(!/\+ .*ntt-notify/.test(r.stdout), 'no raw diff');
  assert.ok(!/Connect Claude Code\?/.test(r.stdout), 'no second question per tool');
  assert.match(r.stdout, /✓  Claude Code/);
  assert.match(r.stdout, /You're all set/);
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('ntt-notify'));
  assert.ok(read(path.join(h, '.codex', 'hooks.json')).includes('ntt-notify'));
  assert.ok(!fs.existsSync(path.join(h, '.cursor', 'hooks.json')), 'Cursor (2) was not picked');
});

test('interactive: "r" reviews every diff and asks per tool', () => {
  const h = fakeHome('cli-review'); seed(h);
  const r = ptySetup(h, ['Connect all', 'Connect Claude Code?', 'Connect Cursor?', 'Connect OpenAI Codex', 'download page'], ['r', 'y', 'n', 'y', 'n']);
  assert.match(r.stdout, /\+ .*ntt-notify/, 'diff was shown');
  assert.match(r.stdout, /–  Cursor +skipped/);
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('ntt-notify'));
  assert.ok(read(path.join(h, '.codex', 'hooks.json')).includes('ntt-notify'));
  assert.ok(!fs.existsSync(path.join(h, '.cursor', 'hooks.json')));
});

test('Claude Code: every profile dir (~/.claude-<name>) gets the hooks; a new one makes setup offer Claude again', () => {
  const h = fakeHome('cli-profiles'); seed(h);
  fs.mkdirSync(path.join(h, '.claude-work')); fs.writeFileSync(path.join(h, '.claude-work', 'settings.json'), '{}\n');
  fs.mkdirSync(path.join(h, '.claude-empty')); // no settings.json: not a profile
  let r = spawnSync(process.execPath, [CLI, 'setup', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.strictEqual(r.status, 0, r.stderr);
  assert.ok(read(path.join(h, '.claude', 'settings.json')).includes('ntt-notify'));
  assert.ok(read(path.join(h, '.claude-work', 'settings.json')).includes('ntt-notify'));
  assert.ok(!fs.existsSync(path.join(h, '.claude-empty', 'settings.json')));
  fs.mkdirSync(path.join(h, '.claude-home')); fs.writeFileSync(path.join(h, '.claude-home', 'settings.json'), '{}\n');
  r = spawnSync(process.execPath, [CLI, 'setup', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.match(r.stderr, / 1  Claude Code/);
  assert.ok(read(path.join(h, '.claude-home', 'settings.json')).includes('ntt-notify'));
  const u = spawnSync(process.execPath, [CLI, 'uninstall', '--all', '--yes'], { env: env(h), encoding: 'utf8' });
  assert.strictEqual(u.status, 0, u.stderr);
  for (const d of ['.claude-work', '.claude-home']) assert.strictEqual(read(path.join(h, d, 'settings.json')), '{}\n', d);
});
