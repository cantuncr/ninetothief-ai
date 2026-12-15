// ntt-notify: discards stdin (SECRET never leaves the process), sends only {tool,event,session_id?,ts}, always exits 0 fast.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const fs = require('fs'), path = require('path'), http = require('http'), { spawn } = require('child_process');
const { startListener } = require('../../core/listener');
const { fakeHome } = require('./helpers');
const NOTIFY = path.join(__dirname, '..', '..', 'notify', 'ntt-notify.js');

const BIG = JSON.stringify({ session_id: 'abc', prompt: 'SECRET_PROMPT '.repeat(20000), last_assistant_message: 'SECRET_PROMPT answer', transcript_path: '/x/SECRET_PROMPT.jsonl' }); // ~280 KB, bigger than a pipe buffer

function run(args, { env, input, keepOpen } = {}) {
  return new Promise(res => {
    const t0 = Date.now(), p = spawn(process.execPath, [NOTIFY, ...args], { env: Object.assign({ PATH: process.env.PATH }, env), stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '', err = '';
    p.stdout.on('data', d => out += d); p.stderr.on('data', d => err += d);
    p.stdin.on('error', () => { });
    if (input != null) p.stdin.write(input);
    if (!keepOpen) p.stdin.end();
    p.on('exit', code => { res({ code, out, err, ms: Date.now() - t0 }); try { p.stdin.destroy(); } catch (e) { } });
  });
}

test('stdin is discarded: SECRET_PROMPT never reaches the network or the listener log', async () => {
  const h = fakeHome('notify-secret'), nttHome = path.join(h, '.ntt');
  // 1) raw capture of everything that arrives on the socket
  const raw = []; const srv = http.createServer((req, res) => { const c = []; req.on('data', d => c.push(d)); req.on('end', () => { raw.push({ headers: req.headers, url: req.url, body: Buffer.concat(c).toString() }); res.writeHead(204); res.end(); }); });
  await new Promise(r => srv.listen(9741, '127.0.0.1', r));
  fs.mkdirSync(nttHome, { recursive: true }); fs.writeFileSync(path.join(nttHome, 'companion.json'), JSON.stringify({ port: 9741, token: 'T'.repeat(32) }));
  const r = await run(['claude', 'start'], { env: { NTT_HOME: nttHome }, input: BIG });
  srv.close();
  assert.strictEqual(r.code, 0); assert.strictEqual(r.out, ''); assert.strictEqual(r.err, '');
  assert.strictEqual(raw.length, 1);
  const all = JSON.stringify(raw);
  assert.ok(!all.includes('SECRET_PROMPT'), 'no secret on the wire');
  const body = JSON.parse(raw[0].body);
  assert.deepStrictEqual(Object.keys(body).sort(), ['event', 'tool', 'ts']);
  assert.strictEqual(body.tool, 'claude'); assert.strictEqual(body.event, 'start');
  assert.ok(!('session_id' in body), 'session id from stdin is NOT used');
  assert.strictEqual(raw[0].url, '/v1/event'); assert.strictEqual(raw[0].headers.authorization, 'Bearer ' + 'T'.repeat(32));

  // 2) the real listener: its log and handler see only the whitelisted fields
  const log = [], got = [];
  const L = await startListener({ home: nttHome, port: 9742, handlers: { onEvent: e => got.push(e) }, log: l => log.push(l) });
  const r2 = await run(['codex', 'stop', '--session', 's-1'], { env: { NTT_HOME: nttHome }, input: BIG });
  await new Promise(x => setTimeout(x, 50));
  await L.close();
  assert.strictEqual(r2.code, 0);
  assert.deepStrictEqual(got, [{ tool: 'codex', event: 'stop', session: 's-1' }]);
  assert.ok(!log.join('\n').includes('SECRET_PROMPT'));
  assert.ok(!fs.readFileSync(path.join(nttHome, 'companion.json'), 'utf8').includes('SECRET'));
  const mode = fs.statSync(path.join(nttHome, 'companion.json')).mode & 0o777; assert.strictEqual(mode, 0o600);
});

test('companion not running: silent no-op, exit 0, fast', async () => {
  const h = fakeHome('notify-off');
  const r = await run(['cursor', 'start', '--print', 'continue'], { env: { NTT_HOME: path.join(h, '.ntt'), NTT_PORT: '9743' }, input: BIG });
  assert.strictEqual(r.code, 0); assert.strictEqual(r.out, '{"continue":true}\n'); assert.strictEqual(r.err, '');
  assert.ok(r.ms < 900, 'took ' + r.ms);
});

test('stdin that never closes cannot block the agent (hard limit)', async () => {
  const h = fakeHome('notify-open');
  const r = await run(['gemini', 'stop', '--print', 'empty'], { env: { NTT_HOME: path.join(h, '.ntt'), NTT_PORT: '9744' }, input: '{"partial":', keepOpen: true });
  assert.strictEqual(r.code, 0); assert.strictEqual(r.out, '{}\n'); assert.ok(r.ms < 1500, 'took ' + r.ms);
});

test('bad arguments: still exit 0 with no output', async () => {
  for (const a of [[], ['claude'], ['claude', 'explode'], ['../x', 'start']]) { const r = await run(a, { env: { NTT_HOME: '/nonexistent', NTT_PORT: '9745' } }); assert.strictEqual(r.code, 0); assert.strictEqual(r.out, ''); }
});

test('fallback to the ninetothief CLI when configured: detached, no stdin, only tool + event', async () => {
  const h = fakeHome('notify-fallback'), nttHome = path.join(h, '.ntt'); fs.mkdirSync(nttHome, { recursive: true });
  const rec = path.join(h, 'called.json'), fake = path.join(h, 'fake-cli.js');
  fs.writeFileSync(fake, `let s='';process.stdin.on('data',d=>s+=d);process.stdin.on('end',()=>require('fs').writeFileSync(${JSON.stringify(rec)},JSON.stringify({argv:process.argv.slice(2),stdin:s})));`);
  fs.writeFileSync(path.join(nttHome, 'fallback.json'), JSON.stringify({ argv: [process.execPath, fake] }));
  const r = await run(['claude', 'start'], { env: { NTT_HOME: nttHome, NTT_PORT: '9746' }, input: BIG });
  assert.strictEqual(r.code, 0);
  for (let i = 0; i < 40 && !fs.existsSync(rec); i++) await new Promise(x => setTimeout(x, 50));
  const c = JSON.parse(fs.readFileSync(rec, 'utf8'));
  assert.deepStrictEqual(c.argv, ['hook', 'prompt', '--src', 'claude']);
  assert.strictEqual(c.stdin, '');
});
