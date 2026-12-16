// Per-tool adapters. Each one says where the tool keeps its hooks and which entries we add.
// Formats re-verified against the docs on 2026-12-15 (URLs in `docs`). `beta` = something is not confirmed; the
// string says what, and the UI shows it.
// Every command we write runs ntt-notify (stdin is discarded, see notify/ntt-notify.js) and prints nothing,
// unless the tool requires JSON on stdout, in which case --print gives a fixed literal.
'use strict';
const path = require('path');
const L = require('./lib');

const dirOr = (...ps) => ps.find(L.exists) || null;
const json = L.jsonTarget;
const hooksKey = (merge, remove, events) => [o => { o.hooks = merge(o.hooks, events); return o; }, o => { if (o.hooks) { o.hooks = remove(o.hooks); if (!Object.keys(o.hooks).length) delete o.hooks; } return o; }];
// Claude Code reads CLAUDE_CONFIG_DIR (default ~/.claude). People who run several profiles (work/personal, or apps
// like Paradev that start Claude with their own config dir) have ~/.claude-<name>/settings.json too: hook them all.
function claudeDirs(ctx) {
  const ds = [ctx.env.CLAUDE_CONFIG_DIR, path.join(ctx.home, '.claude')].filter(Boolean);
  try { for (const n of require('fs').readdirSync(ctx.home)) if (/^\.claude-[\w.-]+$/.test(n) && L.exists(path.join(ctx.home, n, 'settings.json'))) ds.push(path.join(ctx.home, n)); } catch (e) { }
  return [...new Set(ds.map(d => path.resolve(d)))].filter((d, i) => i === 0 || L.exists(d));
}
const cmdHook = (c, extra) => Object.assign({ type: 'command', command: c }, extra || {});

module.exports = [
  {
    id: 'claude', name: 'Claude Code', aliases: ['claude-code', 'cc'],
    docs: 'https://code.claude.com/docs/en/hooks',
    events: { start: 'UserPromptSubmit', stop: 'Stop, StopFailure', wait: 'Notification (permission_prompt, elicitation_dialog)' },
    notes: 'Also covers the Claude Code VS Code/JetBrains extensions (they read the same settings). A Claude Code plugin is in companion/claude-plugin for people who prefer /plugin.',
    detect: ctx => dirOr(...claudeDirs(ctx)) || ctx.which('claude'),
    targets(ctx) {
      const c = ev => [{ hooks: [cmdHook(ctx.cmd('claude', ev), { async: true })] }];
      const ev = {
        UserPromptSubmit: c('start'), Stop: c('stop'), StopFailure: c('stop'),
        Notification: [{ matcher: 'permission_prompt|elicitation_dialog', hooks: [cmdHook(ctx.cmd('claude', 'wait'), { async: true })] }],
      };
      return claudeDirs(ctx).map(d => json(path.join(d, 'settings.json'), ...hooksKey(L.claudeMerge, L.claudeRemove, ev)));
    },
  },
  {
    id: 'copilot', name: 'GitHub Copilot (VS Code agent + Copilot CLI)', aliases: ['vscode-copilot', 'copilot-cli'],
    docs: 'https://docs.github.com/en/copilot/reference/hooks-configuration',
    events: { start: 'userPromptSubmitted', stop: 'agentStop', wait: 'notification (permission_prompt, elicitation_dialog; CLI only)' },
    beta: 'VS Code agent hooks are in preview; the "notification" (needs input) event is documented for Copilot CLI only.',
    detect: ctx => dirOr(ctx.env.COPILOT_HOME || path.join(ctx.home, '.copilot')) || ctx.which('copilot') || ctx.which('code'),
    targets(ctx) {
      const h = (ev, extra) => Object.assign({ type: 'command', bash: ctx.win ? undefined : ctx.cmd('copilot', ev), powershell: ctx.win ? '& ' + ctx.cmd('copilot', ev) : undefined, timeoutSec: 5 }, extra || {});
      const file = path.join(ctx.env.COPILOT_HOME || path.join(ctx.home, '.copilot'), 'hooks', 'ntt-notify.json');
      const content = JSON.stringify({ version: 1, hooks: {
        userPromptSubmitted: [h('start')], agentStop: [h('stop')],
        notification: [h('wait', { matcher: 'permission_prompt|elicitation_dialog' })],
      } }, null, 2) + '\n';
      return [L.ownedTarget(file, content)];
    },
  },
  {
    id: 'cursor', name: 'Cursor', aliases: [],
    docs: 'https://cursor.com/docs/agent/hooks (now docs.grok.com/build/agents-window/hooks)',
    events: { start: 'beforeSubmitPrompt', stop: 'stop', wait: '— (no event)' },
    beta: 'Some Cursor builds do not load the user-level ~/.cursor/hooks.json; if nothing happens, copy it to <project>/.cursor/hooks.json.',
    detect: ctx => dirOr(path.join(ctx.home, '.cursor')) || ctx.which('cursor') || ctx.which('cursor-agent'),
    targets(ctx) {
      const ev = {
        beforeSubmitPrompt: [{ command: ctx.cmd('cursor', 'start', '--print continue'), timeout: 5 }],
        stop: [{ command: ctx.cmd('cursor', 'stop', '--print empty'), timeout: 5 }],
      };
      return [json(path.join(ctx.home, '.cursor', 'hooks.json'), o => { o.version = o.version || 1; o.hooks = L.flatMerge(o.hooks, ev); return o; }, o => { if (o.hooks) o.hooks = L.flatRemove(o.hooks); return o; })];
    },
  },
  {
    id: 'codex', name: 'OpenAI Codex (CLI, IDE extension, app)', aliases: [],
    docs: 'https://learn.chatgpt.com/docs/hooks',
    events: { start: 'UserPromptSubmit', stop: 'Stop', wait: 'PermissionRequest' },
    detect: ctx => dirOr(ctx.env.CODEX_HOME || path.join(ctx.home, '.codex')) || ctx.which('codex'),
    afterInstall: () => 'Codex skips new hooks until you trust them: run /hooks in Codex (or Settings > Hooks in the app) once and approve the three ntt-notify hooks.',
    targets(ctx) {
      const c = ev => [{ hooks: [cmdHook(ctx.cmd('codex', ev), { timeout: 5, async: true })] }];
      const ev = { UserPromptSubmit: c('start'), Stop: c('stop'), PermissionRequest: [{ matcher: '*', hooks: [cmdHook(ctx.cmd('codex', 'wait'), { timeout: 5, async: true })] }] };
      return [json(path.join(ctx.env.CODEX_HOME || path.join(ctx.home, '.codex'), 'hooks.json'), ...hooksKey(L.claudeMerge, L.claudeRemove, ev))];
    },
  },
  {
    id: 'gemini', name: 'Gemini CLI', aliases: ['gemini-cli'],
    docs: 'https://geminicli.com/docs/hooks/',
    events: { start: 'BeforeAgent', stop: 'AfterAgent', wait: 'Notification (ToolPermission)' },
    detect: ctx => ctx.which('gemini') || dirOr(path.join(ctx.home, '.gemini', 'settings.json')),
    targets(ctx) {
      const p = '--print empty'; // Gemini parses stdout as JSON
      const c = ev => [{ matcher: '*', hooks: [{ name: 'ntt-notify-' + ev, type: 'command', command: ctx.cmd('gemini', ev, p), timeout: 3000 }] }];
      const ev = { BeforeAgent: c('start'), AfterAgent: c('stop'), Notification: c('wait') };
      return [json(path.join(ctx.home, '.gemini', 'settings.json'), ...hooksKey(L.claudeMerge, L.claudeRemove, ev))];
    },
  },
  {
    id: 'antigravity', name: 'Google Antigravity (IDE + CLI)', aliases: ['agy'],
    docs: 'https://antigravity.google/docs/hooks',
    events: { start: 'PreInvocation (first one per turn)', stop: 'Stop', wait: '— (no event)' },
    beta: 'Whether the IDE reads ~/.gemini/config/hooks.json like the CLI is not confirmed; Stop was reported not firing on Windows 1.107.',
    detect: ctx => dirOr(path.join(ctx.home, '.gemini', 'config'), path.join(ctx.home, '.gemini', 'antigravity'), path.join(ctx.home, '.gemini', 'antigravity-cli')) || ctx.which('antigravity') || ctx.which('agy'),
    targets(ctx) {
      // PreInvocation fires before every model call; the companion treats repeated starts in a running turn as one.
      const p = '--print empty';
      const ours = { PreInvocation: [{ type: 'command', command: ctx.cmd('antigravity', 'start', p), timeout: 3 }], Stop: [{ type: 'command', command: ctx.cmd('antigravity', 'stop', p), timeout: 3 }] };
      return [json(path.join(ctx.home, '.gemini', 'config', 'hooks.json'), o => { o['ntt-notify'] = ours; return o; }, o => { delete o['ntt-notify']; return o; })];
    },
  },
  {
    id: 'devin', name: 'Windsurf / Devin Desktop + Devin CLI', aliases: ['windsurf-next'],
    docs: 'https://docs.devin.ai/desktop/cascade/hooks',
    events: { start: 'UserPromptSubmit', stop: 'Stop', wait: 'PermissionRequest' },
    notes: 'Devin also runs Claude Code hooks by default; the companion merges the duplicate events.',
    detect: ctx => dirOr(path.join(devinDir(ctx)), path.join(ctx.home, '.codeium', 'windsurf')) || ctx.which('devin') || ctx.which('windsurf'),
    targets(ctx) {
      const c = ev => [{ matcher: '', hooks: [cmdHook(ctx.cmd('devin', ev), { timeout: 5 })] }];
      const ev = { UserPromptSubmit: c('start'), Stop: c('stop'), PermissionRequest: c('wait') };
      return [json(path.join(devinDir(ctx), 'config.json'), ...hooksKey(L.claudeMerge, L.claudeRemove, ev))];
    },
  },
  {
    id: 'windsurf', name: 'Windsurf (legacy Cascade hooks)', aliases: ['cascade'],
    docs: 'https://docs.windsurf.com/windsurf/cascade/hooks (now redirects to docs.devin.ai)',
    events: { start: 'pre_user_prompt', stop: 'post_cascade_response', wait: '— (no event)' },
    beta: 'The legacy format is no longer in the official docs (taken from older docs and third-party installers). Prefer "Windsurf / Devin" on current builds.',
    detect: ctx => dirOr(path.join(ctx.home, '.codeium', 'windsurf')),
    targets(ctx) {
      const ev = { pre_user_prompt: [{ command: ctx.cmd('windsurf', 'start'), show_output: false }], post_cascade_response: [{ command: ctx.cmd('windsurf', 'stop') }] };
      return [json(path.join(ctx.home, '.codeium', 'windsurf', 'hooks.json'), o => { o.hooks = L.flatMerge(o.hooks, ev); return o; }, o => { if (o.hooks) { o.hooks = L.flatRemove(o.hooks); if (!Object.keys(o.hooks).length) delete o.hooks; } return o; })];
    },
  },
  {
    id: 'kiro', name: 'Kiro', aliases: ['kiro-cli'],
    docs: 'https://kiro.dev/docs/hooks/types/',
    events: { start: 'UserPromptSubmit', stop: 'Stop', wait: 'PermissionRequest' },
    beta: 'Global ~/.kiro/hooks/ is documented for Kiro CLI V3; whether the Kiro IDE reads it is not confirmed (copy to <project>/.kiro/hooks/ if not).',
    detect: ctx => dirOr(path.join(ctx.home, '.kiro')) || ctx.which('kiro') || ctx.which('kiro-cli'),
    targets(ctx) {
      const h = (ev, trig) => ({ name: 'ntt-notify-' + ev, trigger: trig, action: { type: 'command', command: ctx.cmd('kiro', ev) }, timeout: 5 });
      const content = JSON.stringify({ version: 'v1', hooks: [h('start', 'UserPromptSubmit'), h('stop', 'Stop'), h('wait', 'PermissionRequest')] }, null, 2) + '\n';
      return [L.ownedTarget(path.join(ctx.home, '.kiro', 'hooks', 'ntt-notify.json'), content)];
    },
  },
  {
    id: 'junie', name: 'Junie CLI (JetBrains)', aliases: [],
    docs: 'https://junie.jetbrains.com/docs/junie-cli-hooks.html',
    events: { start: 'UserPromptSubmit', stop: 'Stop, StopFailure', wait: '— (skipped: a PermissionRequest hook that exits 0 auto-approves)' },
    detect: ctx => dirOr(path.join(ctx.home, '.junie')) || ctx.which('junie'),
    targets(ctx) {
      const c = ev => [{ hooks: [cmdHook(ctx.cmd('junie', ev), { timeout: 5, async: true })] }];
      return [json(path.join(ctx.home, '.junie', 'config.json'), ...hooksKey(L.claudeMerge, L.claudeRemove, { UserPromptSubmit: c('start'), Stop: c('stop'), StopFailure: c('stop') }))];
    },
  },
  ...require('./tools-c'),
];

function devinDir(ctx) { return ctx.win ? path.join(ctx.appData, 'devin') : path.join(ctx.xdgConfig, 'devin'); }
