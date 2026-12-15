# Nine to Thief — play while your AI works

Your AI is thinking. Steal the fridge.

**Nine to Thief** is a free 3D party game: bean office workers, hidden thieves acting normal, a hidden hunter. This repo holds the open-source pieces that pop up a 90-second **Quick Shift** match while your AI tool works, and tell you when the answer is ready.

## Install (pick one)

| Where you use AI | Do this once |
| --- | --- |
| Terminal & IDE agents (Claude Code, Codex, Gemini CLI, Copilot, Cursor, Windsurf, Antigravity, Kiro, opencode, Amp, Goose, Junie, Cline, Aider) | `npx ninetothief setup` |
| Claude Code plugin | `/plugin marketplace add cantuncr/ninetothief-ai` then `/plugin install ninetothief@ninetothief` |
| Wrap any command | `npx ninetothief -- npm test` |
| Browser chats (ChatGPT, Claude, Gemini, …) | Chrome extension (`chrome-extension/`) |
| Desktop apps & hotkey ⌥⌘9 / Ctrl+Alt+9 | Menu-bar companion (`companion/`) |
| VS Code, Cursor, Windsurf, Antigravity | Editor extension (`companion/vscode/`) |

Undo everything: `npx ninetothief uninstall --all` (restores your config files byte-for-byte).

## Privacy — audit it in two minutes

AI tools pipe your prompt and the answer into hook commands. Our hook command, [`notify/ntt-notify.js`](notify/ntt-notify.js), **reads that input and throws it away without parsing it**. It only sends `{tool, event: start|stop|wait, ts}` to `127.0.0.1`. No analytics, no prompts, no answers. The Chrome extension never reads chat content either; it only checks whether a "stop generating" button is on screen. See [`companion/PRIVACY.md`](companion/PRIVACY.md).

## Layout

- `.claude-plugin/`, `plugins/ninetothief/` — Claude Code plugin marketplace (see [PLUGIN.md](PLUGIN.md))
- `notify/` — the tiny hook command (no dependencies)
- `cli/` — the `ninetothief` npm package (setup wizard, integrations, command wrapper)
- `companion/` — Electron menu-bar app, adapters for 15 tools, VS Code extension
- `chrome-extension/` — Manifest V3 extension, no permissions

Made by CTSS LLC. Not affiliated with any AI vendor; product names belong to their owners.
