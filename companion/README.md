# Nine to Thief Companion — play while your AI works

A tray / menu-bar app. When an AI coding tool has been working for more than ~12 s, a small always-on-top window
(520x340, bottom-right, resizable, remembers its place) opens **Nine to Thief** in Quick Shift mode
(`?quick=1&src=<tool>`, 90-second drop-in rounds). When the tool finishes you get **"✅ <Tool> finished"** in the
window, a tray badge and (optionally) a system notification. The window stays until you close or minimize it.

```
AI tool hook ──► ntt-notify <tool> start|stop|wait ──► 127.0.0.1:39591 (companion) ──► game window
                 (stdin discarded)                      {tool, event, session?, ts}     postMessage mesai:*
                         └─ companion not running ──► ninetothief CLI (small browser window, optional)
```

## Install (user-facing commands)

| Path | Command |
| --- | --- |
| One-step wizard (detects your tools, asks, shows diffs) | `npx ninetothief setup` |
| Claude Code plugin | `/plugin marketplace add cantuncr/ninetothief-ai` then `/plugin install ninetothief@ninetothief` |
| Claude Code plugin, from a shell | `claude plugin marketplace add cantuncr/ninetothief-ai` then `claude plugin install ninetothief@ninetothief` |
| Connect a single tool | `npx ninetothief integrate <tool>` (or `--all` for every tool found) |
| Remove everything again | `npx ninetothief uninstall --all` (or `uninstall <tool>`) |
| See what is connected | `npx ninetothief integrations` |
| VS Code / Cursor / Windsurf / Antigravity / Kiro | install **"Nine to Thief — Play while AI works"** (Marketplace / Open VSX), then run *Nine to Thief: Set up AI integrations* |
| Companion app | download, start it, then tray → **AI tool integrations** (or Settings…) |

`cantuncr/ninetothief-ai` is the GitHub repository that holds the contents of `companion/claude-plugin/` at its root.
`<tool>` is one of: `claude copilot cursor codex gemini antigravity devin windsurf kiro junie goose opencode amp cline aider`.

The companion is optional. Without it, ntt-notify hands the event to the `ninetothief` CLI (set up by `setup`), which
opens the game in a small Chrome/Edge/Brave app window after 15 s and shows "done" through the game server.

## Support matrix

What each integration hooks, and what was tested here (fake HOME, 2026-12-15). *Install/uninstall*: merged into a config
that already had the user's own hooks, valid JSON/YAML/JS afterwards, uninstall restores the file byte-for-byte.
*Signal*: the installed command/plugin was executed and the companion received the event. Real tool binaries were not
run (none installed here); event names and file formats were re-checked against the docs linked in `adapters/tools*.js`.

| Tool | File written | Start | Stop | Needs input | Install / uninstall | Signal | Status |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Claude Code (CLI, VS Code & JetBrains ext.) | `~/.claude/settings.json` (or `$CLAUDE_CONFIG_DIR`) — or the plugin | `UserPromptSubmit` | `Stop`, `StopFailure` | `Notification` permission_prompt / elicitation_dialog | ✅ | ✅ (settings hook + installed plugin) | stable |
| GitHub Copilot (VS Code agent + Copilot CLI) | `~/.copilot/hooks/ntt-notify.json` | `userPromptSubmitted` | `agentStop` | `notification` (CLI only) | ✅ | — | beta: VS Code agent hooks are preview; "needs input" is CLI-only |
| Cursor | `~/.cursor/hooks.json` | `beforeSubmitPrompt` (prints `{"continue":true}`) | `stop` | — | ✅ | — | beta: some builds ignore the user-level file → copy it to `<project>/.cursor/hooks.json` |
| OpenAI Codex | `~/.codex/hooks.json` (or `$CODEX_HOME`) | `UserPromptSubmit` | `Stop` | `PermissionRequest` | ✅ | — | stable; **approve once with `/hooks`** (Codex skips untrusted hooks) |
| Gemini CLI | `~/.gemini/settings.json` | `BeforeAgent` | `AfterAgent` | `Notification` | ✅ | ✅ (prints `{}` as required, even with a minimal PATH) | stable |
| Google Antigravity | `~/.gemini/config/hooks.json` | `PreInvocation` (first per turn) | `Stop` | — | ✅ | — | beta: IDE reading the global file unconfirmed; Stop reported missing on Windows 1.107 |
| Windsurf / Devin Desktop + Devin CLI | `~/.config/devin/config.json` | `UserPromptSubmit` | `Stop` | `PermissionRequest` | ✅ | — | stable |
| Windsurf (legacy Cascade hooks) | `~/.codeium/windsurf/hooks.json` | `pre_user_prompt` | `post_cascade_response` | — | ✅ | — | beta: no longer in the official docs |
| Kiro | `~/.kiro/hooks/ntt-notify.json` | `UserPromptSubmit` | `Stop` | `PermissionRequest` | ✅ | — | beta: global dir documented for Kiro CLI V3; IDE unconfirmed |
| Junie CLI | `~/.junie/config.json` | `UserPromptSubmit` | `Stop`, `StopFailure` | — (a PermissionRequest hook that exits 0 auto-approves, so we don't add one) | ✅ | — | stable |
| Goose | `~/.agents/plugins/ntt-notify/` | `UserPromptSubmit` | `Stop` | — | ✅ | — | beta on Windows (goose runs hooks with `sh`) |
| opencode | `~/.config/opencode/plugins/ntt-notify.js` | `session.execution.started` (v2) / `session.status` busy (v1) | `session.idle` | `permission.asked` | ✅ | ✅ (v1 + v2 API, mocked host) | beta: v1 busy payload unconfirmed |
| Amp | `~/.config/amp/plugins/ntt-notify.ts` | `agent.start` | `agent.end` | — | ✅ | ✅ (mocked host) | beta: plugin activation not fully documented (`thread: reload configuration`) |
| Cline (macOS/Linux) | `~/Documents/Cline/Hooks/{UserPromptSubmit,TaskComplete,TaskCancel}` | `UserPromptSubmit` | `TaskComplete`, `TaskCancel` | — | ✅ | ✅ (script run, prints `{"cancel":false}`) | beta: stop is per task; older versions need *Enable Hooks* |
| Aider | `~/.aider.conf.yml` (marked block) | — | `notifications-command` | (fires at y/n prompts too) | ✅ | — | beta: no start signal (use the hotkey or `ninetothief -- aider …`) |
| Claude / ChatGPT / Perplexity desktop apps | — | hotkey | hotkey | — | — | — | hotkey ⌥⌘9 / Ctrl+Alt+9; experimental watcher, see `watcher/DESIGN.md` |

Duplicate signals: Devin and Cursor also run Claude Code's hooks, and Copilot reads a repo's `.claude/settings.json`.
The companion folds a `claude` event that arrives within 2.5 s of the real tool's event into one session named after
the real tool.

## What is sent, what is never read

- Hooks pipe a JSON payload (prompt, answer, transcript path…) into `ntt-notify`. **ntt-notify reads stdin into a no-op
  handler and drops it**: never parsed, logged, stored or forwarded.
- It sends exactly `{"tool","event","session_id"?,"ts"}` to `http://127.0.0.1:<port>/v1/event` with the token from
  `~/.ntt/companion.json` (mode 0600). `session_id` only if you pass `--session` or set `NTT_SESSION`.
- The companion's listener whitelists `tool` (`[a-z0-9-]`, ≤32), `event` (start/stop/wait) and `session`; everything else
  in the body is dropped. It rejects requests without the token, with a non-loopback `Host`, or with an `Origin` header.
  `~/.ntt/events.log` holds only `{at, tool, event, session}`.
- Without the companion, and only if `ninetothief setup` wrote `~/.ntt/fallback.json`: the CLI is started detached with
  `hook prompt|stop --src <tool>` and **no stdin**; it sends `{tok, ev, src}` to the game server (see `tools/cli/README.md`).
- The game itself runs from the game server; the window passes it `mesai:generating` / `mesai:answer-ready` only.

**Audit ntt-notify in two minutes:** read `notify/ntt-notify.js` (~90 lines, no dependencies, comments explain each
part) and the 10-line `notify/ntt-notify` shell wrapper. The installed copy lives in `~/.ntt/bin/` — `diff` it against
the source. The test `test/unit/notify.test.js` pipes a 280 KB payload full of `SECRET_PROMPT` and checks the raw bytes
on the socket, the listener log and the token file.

## Using it

- **Hotkey** ⌥⌘9 (macOS) / Ctrl+Alt+9: show/hide the game any time. This is the supported path for the Claude,
  ChatGPT and Perplexity desktop apps (they emit no signals).
- **Tray menu:** status · Open/Hide game · Pause auto-open for 1 hour · AI tool integrations (on/off, installed / not
  installed, last event) · Watch desktop chat apps (experimental) · Settings… · Start at login · Quit.
- **Settings** (`ui/settings.html`): game address, debounce seconds (default 12), idle minutes (default 30), hotkey,
  notifications, language, start at login, experimental watcher, and the integrations list with diff → Apply.
- **Wait** ("needs your input") shows an orange banner + notification; the match keeps going.
- **Health check:** a start with no stop for 30 minutes is marked idle and dropped.
- The window opens without stealing focus (`showInactive`), so typing in your editor is never interrupted.

Strings live in `locales/en.json` and `locales/tr.json`; add a language by dropping in `xx.json` (it appears in the
language list automatically; missing keys fall back to English).

## Develop

```sh
cd companion
npm install                 # electron, electron-builder, yaml (tests only) — dev dependencies only
npm start                   # tray app; NTT_GAME_URL=http://localhost:8080 npm start for a local game server
npm test                    # unit tests: adapters, notify privacy, sessions, CLI wizard, VS Code extension (fake HOMEs)
node test/e2e.mjs           # real game server + Electron + ntt-notify (ports 9721/9722)
node scripts/sync.js        # copy notify/ + adapters/ into claude-plugin/, vscode/lib/, ../tools/cli/lib/
```

Env for dev/tests: `NTT_HOME` (instead of `~/.ntt`), `NTT_PORT`, `NTT_GAME_URL`, `NTT_DEBOUNCE_SEC`, `NTT_TEST=1`
(hidden window, no OS notifications/login item), `NTT_TEST_LOG` (JSON-lines report), `NTT_OPEN_SETTINGS=1`.

## Build & package

```sh
npm run dist:mac      # dmg + zip (universal signing/notarization: see below)
npm run dist:win      # NSIS installer
npm run dist:linux    # AppImage
```

`package.json → build` is the electron-builder config: `LSUIElement` (menu-bar only app on macOS), hardened runtime +
`build/entitlements.mac.plist`, `notify/` and `watcher/` unpacked from the asar. Add `build/icon.png` (1024²) before
the first release (the brand icon is in `presskit/brand/`).

### Owner's manual steps (signing costs)

- **macOS (Apple Developer Program, already owned, $99/yr):** create a *Developer ID Application* certificate, then
  build with `CSC_LINK` / `CSC_KEY_PASSWORD` (the .p12) and `APPLE_ID`, `APPLE_APP_SPECIFIC_PASSWORD`, `APPLE_TEAM_ID`
  and `"notarize": true` under `build.mac`. Notarization itself is free. Without it Gatekeeper blocks the app.
- **Windows:** unsigned installers show a SmartScreen warning. An OV code-signing certificate costs roughly
  $200–400/yr, EV roughly $300–600/yr (private key must be on a hardware token/HSM since 2023); Azure Trusted Signing
  is about $10/month where eligible. Prices vary by vendor; check before buying.
- **Linux:** no signing needed.
- **VS Code extension:** VS Code Marketplace — free (Azure DevOps organization + personal access token,
  `vsce create-publisher`, set `publisher` in `vscode/package.json`, then `vsce publish`). Open VSX — free (Eclipse
  account, sign the publisher agreement, `npx ovsx create-namespace <publisher>`, `npx ovsx publish`). Cursor, Windsurf,
  Antigravity, Kiro and VSCodium install from Open VSX. `cd vscode && npm run package` builds the `.vsix` locally.
- **Claude Code plugin:** push `claude-plugin/` as the root of a public GitHub repo; replace `cantuncr/ninetothief-ai` above.
- **CLI:** `npm publish` from `tools/cli` (its `prepack` bundles `lib/`), see `tools/cli/README.md`.
- Replace the placeholder game URL `https://ninetothief.onrender.com` (`core/config.js`, `vscode/package.json`,
  plugin homepage, `tools/cli`) and the companion download URL in `tools/cli/bin/integrate.js`.

## Files

| Path | What |
| --- | --- |
| `main.js` | Electron main: tray, listener, game window, hotkey, settings, notifications |
| `core/` | `listener.js` (127.0.0.1 HTTP + token), `sessions.js` (debounce, multi-session, wait, idle, mirror merge), `config.js`, `i18n.js` |
| `ui/` | game window shell (`game.*`, draggable bar + banner + iframe) and settings page (`settings.*`) |
| `notify/` | `ntt-notify.js` + `ntt-notify` (sh) + `ntt-notify.cmd` |
| `adapters/` | installers: `index.js` (plan / install / uninstall / status), `lib.js` (merge, backup, diff), `tools.js`, `tools-c.js` |
| `watcher/` | experimental desktop-app watcher (JXA / UI Automation) + `DESIGN.md` |
| `claude-plugin/` | Claude Code marketplace + plugin (its own GitHub repo) |
| `vscode/` | VS Code-family extension (plain JS, `lib/` is synced) |
| `locales/` | `en.json`, `tr.json` |
| `test/` | unit tests + `e2e.mjs` |
