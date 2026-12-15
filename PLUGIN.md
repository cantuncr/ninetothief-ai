# Nine to Thief — Claude Code plugin

Play a 90-second round of **Nine to Thief** (an original 3D party game) while Claude works.
After ~12 s of work a small game window opens; when Claude is done you get "✅ Claude finished".

This folder is laid out as its own GitHub repository (a Claude Code plugin marketplace with one plugin).

## Install

In Claude Code:

```
/plugin marketplace add cantuncr/ninetothief-ai
/plugin install ninetothief@ninetothief
```

or from a shell:

```sh
claude plugin marketplace add cantuncr/ninetothief-ai
claude plugin install ninetothief@ninetothief
```

Remove: `/plugin uninstall ninetothief@ninetothief` (and `/plugin marketplace remove ninetothief`).

## How it works

- `hooks/hooks.json` runs `scripts/ntt-notify claude start|stop|wait` (async, never blocks Claude).
- With the **Nine to Thief Companion** app running, the event goes to it on `127.0.0.1` (always-on-top window,
  ⌥⌘9 / Ctrl+Alt+9 hotkey, tray).
- Without the companion, ntt-notify starts the `ninetothief` CLI (`npx -y ninetothief hook prompt|stop`), which opens the
  game in a small browser app window after 15 s and shows "Claude is done!" through the game server.
- Needs Node.js on PATH (ntt-notify is a ~90-line Node script; read it, it is short).

## Privacy

Hook input (your prompt, Claude's answer, transcript path) is piped into ntt-notify and **discarded unread**.
Only `{tool: "claude", event, ts}` is sent to 127.0.0.1. The CLI fallback sends `{tok, ev, src}` to the game server.
