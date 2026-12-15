// Adapters that install small plugin/script files (Goose, opencode, Amp, Cline) or a YAML block (Aider).
'use strict';
const path = require('path');
const L = require('./lib');
const dirOr = (...ps) => ps.find(L.exists) || null;

// JS snippet that runs ntt-notify without waiting for it (plugins must never slow the agent down)
const jsRun = (argv, win) => `import { spawn } from 'node:child_process';
function ntt(ev) {
  try { ${win ? `spawn('cmd.exe', ['/d', '/c', ${JSON.stringify(argv[0])}, TOOL, ev]` : `spawn(${JSON.stringify(argv[0])}, [TOOL, ev]`}, { stdio: 'ignore', detached: true, windowsHide: true }).unref(); } catch (e) { }
}`;

module.exports = [
  {
    id: 'goose', name: 'Goose', aliases: [],
    docs: 'https://goose-docs.ai/blog/2026/05/14/goose-hooks',
    events: { start: 'UserPromptSubmit', stop: 'Stop', wait: '— (no event)' },
    beta: 'On Windows goose runs hooks with `sh`, so Git Bash or WSL must be on PATH (not tested).',
    detect: ctx => ctx.which('goose') || dirOr(path.join(ctx.xdgConfig, 'goose'), path.join(ctx.home, '.agents')),
    targets(ctx) {
      const dir = path.join(ctx.env.GOOSE_PATH_ROOT || ctx.home, '.agents', 'plugins', 'ntt-notify');
      const c = ev => [{ hooks: [{ type: 'command', command: ctx.cmd('goose', ev), timeout: 5 }] }];
      return [
        L.ownedTarget(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'ntt-notify', version: '0.1.0', description: 'Nine to Thief: tells the companion app when goose starts/finishes a turn (ntt-notify). Sends no content.' }, null, 2) + '\n'),
        L.ownedTarget(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { UserPromptSubmit: c('start'), Stop: c('stop') } }, null, 2) + '\n'),
      ];
    },
  },
  {
    id: 'opencode', name: 'opencode', aliases: [],
    docs: 'https://opencode.ai/docs/plugins/',
    events: { start: 'session.execution.started (v2) / session.status busy (v1)', stop: 'session.idle', wait: 'permission.asked' },
    beta: 'The v1 "busy" status payload and loading a plugin without the @opencode/plugin import are not confirmed.',
    detect: ctx => ctx.which('opencode') || dirOr(path.join(ctx.xdgConfig, 'opencode')),
    targets(ctx) {
      const src = `// ntt-notify plugin for opencode (Nine to Thief). Installed by the companion; remove it with
// "ninetothief unintegrate opencode". Only tells the companion start/stop/wait: no event content is read or sent.
${jsRun(ctx.argv('opencode', 'start'), ctx.win)}
const TOOL = 'opencode';
function onEvent(e) {
  const t = e && e.type;
  if (t === 'session.execution.started') ntt('start');
  else if (t === 'session.status') { const s = e.properties && e.properties.status; if (s && (s === 'busy' || s.type === 'busy')) ntt('start'); }
  else if (t === 'session.idle') ntt('stop');
  else if (t === 'permission.asked') ntt('wait');
}
export default {
  id: 'ntt-notify',
  // opencode v2
  setup(ctx) {
    const ac = new AbortController();
    (async () => { try { for await (const e of ctx.event.subscribe({ signal: ac.signal, types: ['session.execution.started', 'session.idle', 'permission.asked'] })) onEvent(e); } catch (err) { } })();
    return () => ac.abort();
  },
  // opencode v1
  async server() { return { event: async ({ event }) => onEvent(event) }; },
};
`;
      return [L.ownedTarget(path.join(ctx.xdgConfig, 'opencode', 'plugins', 'ntt-notify.js'), src)];
    },
  },
  {
    id: 'amp', name: 'Amp', aliases: ['ampcode'],
    docs: 'https://ampcode.com/docs/plugin-api',
    events: { start: 'agent.start', stop: 'agent.end', wait: '— (no event)' },
    beta: 'How Amp activates system plugins is not fully documented; after install run "thread: reload configuration" and check `amp plugins list`.',
    detect: ctx => ctx.which('amp') || dirOr(path.join(ctx.xdgConfig, 'amp')),
    targets(ctx) {
      const src = `// ntt-notify plugin for Amp (Nine to Thief). Installed by the companion; remove it with
// "ninetothief unintegrate amp". Only tells the companion start/stop: no prompt or event content is read or sent.
${jsRun(ctx.argv('amp', 'start'), ctx.win)}
const TOOL = 'amp';
export default function (amp: any) {
  amp.on('agent.start', async () => { ntt('start'); });
  amp.on('agent.end', async () => { ntt('stop'); }); // returns nothing (a returned action would start a new turn)
}
`;
      return [L.ownedTarget(path.join(ctx.xdgConfig, 'amp', 'plugins', 'ntt-notify.ts'), src)];
    },
  },
  {
    id: 'cline', name: 'Cline (macOS/Linux)', aliases: [],
    docs: 'https://docs.cline.bot (hooks) · https://cline.bot/blog/cline-v3-36-hooks',
    events: { start: 'UserPromptSubmit', stop: 'TaskComplete, TaskCancel', wait: '— (Notification hook not wired yet)' },
    beta: 'Stop is per task, not per message. Older Cline versions need Settings > Features > Enable Hooks. Windows (.ps1) not supported here.',
    unsupported: ctx => ctx.win ? 'Cline hook scripts are macOS/Linux only in this installer.' : null,
    detect: ctx => dirOr(path.join(ctx.home, 'Documents', 'Cline'), path.join(ctx.home, '.cline')),
    targets(ctx) {
      if (ctx.win) return [];
      const dir = path.join(ctx.home, 'Documents', 'Cline', 'Hooks');
      const script = ev => `#!/bin/sh
# ntt-notify hook for Cline (Nine to Thief). Discards Cline's JSON input, tells the companion "${ev}", allows the action.
cat >/dev/null
${ctx.cmd('cline', ev)} </dev/null >/dev/null 2>&1 &
echo '{"cancel":false}'
`;
      return [
        L.ownedTarget(path.join(dir, 'UserPromptSubmit'), script('start'), 0o755),
        L.ownedTarget(path.join(dir, 'TaskComplete'), script('stop'), 0o755),
        L.ownedTarget(path.join(dir, 'TaskCancel'), script('stop'), 0o755),
      ];
    },
  },
  {
    id: 'aider', name: 'Aider (finish only)', aliases: [],
    docs: 'https://aider.chat/docs/usage/notifications.html',
    events: { start: '— (no event; use `ninetothief -- aider ...` to wrap a run)', stop: 'notifications-command', wait: '(same command also fires at y/n prompts)' },
    beta: 'Aider has no start signal, so the game never opens by itself; open it with the hotkey. The finish signal also fires at confirm prompts.',
    detect: ctx => ctx.which('aider') || dirOr(path.join(ctx.home, '.aider.conf.yml')),
    targets(ctx) {
      const yq = s => '"' + s.replace(/\\/g, '\\\\').replace(/"/g, '\\"') + '"';
      const block = `notifications: true\nnotifications-command: ${yq(ctx.cmd('aider', 'stop'))}`;
      const conflict = text => /^(notifications|notifications-command|notifications_command)\s*:/m.test(text)
        ? `${path.join(ctx.home, '.aider.conf.yml')} already sets notifications. Add "ntt-notify aider stop" to your own notifications-command by hand.` : null;
      return [L.blockTarget(path.join(ctx.home, '.aider.conf.yml'), block, conflict)];
    },
  },
];
