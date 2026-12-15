# ninetothief

Command names: `ninetothief`, short `nine2thief` (`mesai-wait` still works as an old alias).

Play a 90-second round of **Nine to Thief: Quick Shift** while your build, test suite or AI agent is working.
When the work is done, the game shows a banner: *"Your command finished"* or *"Claude is done!"*.

Node 18+, no dependencies. Not published yet (see "Publishing" below).

## Wrap any command

```sh
npx ninetothief -- npm test
npx ninetothief -- cargo build --release
npx ninetothief make            # "--" is optional when the command does not start with "-"
```

- If the command is still running after 3 s (`--after N`), the game opens in Quick Play.
  It uses a small app window (Chrome / Edge / Brave `--app`, 560x400) when one is installed, otherwise your default browser.
  If a game window for your session is already open, it only gets a heads-up instead of a new window.
- When the command ends, the game shows "your command finished" (orange if the exit code was not 0).
- `ninetothief` prints the exit status to stderr and exits with **the same exit code**, so it is safe in scripts.
- Ctrl+C goes to the wrapped command.

## Set up your AI tools (one command)

```sh
npx ninetothief setup
```

- Finds the AI tools on this machine: Claude Code, GitHub Copilot (VS Code agent + CLI), Cursor, Codex, Gemini CLI,
  Antigravity, Windsurf/Devin, Kiro, Junie CLI, Goose, opencode, Amp, Cline, Aider.
- Shows a checklist (`Found: 1) Claude Code ✓, 2) Cursor ✓ … Connect all of them? [Y/n, or numbers like "1 3"]`), then for
  each tool the exact diff of its config file and asks y/N. A backup is written next to every file it changes.
- Offers (optionally) the companion app download page. Without the companion the game opens in a small browser app window.
- `--yes` connects everything found without asking (for scripts).

| | |
| --- | --- |
| `ninetothief integrate <tool>` / `--all` | connect one tool / every tool found |
| `ninetothief uninstall <tool>` / `--all` | remove our hooks again (alias `unintegrate`); files you did not touch since are restored byte-for-byte |
| `ninetothief integrations` | list tools: found / connected / beta |

The hooks run `~/.ntt/bin/ntt-notify <tool> start|stop|wait`, which discards the hook input unread. With the
Nine to Thief Companion app running, the event goes to it (127.0.0.1); otherwise ntt-notify starts this CLI
(`hook prompt|stop --src <tool>`, see `~/.ntt/fallback.json`). Details, per-tool table and privacy: `companion/README.md`.
`hook install` below is the older Claude-only path; `setup` replaces those entries.

## Claude Code (older, Claude-only)

```sh
npm i -g ninetothief        # recommended: hooks then run without npx
ninetothief hook install    # shows the diff of ~/.claude/settings.json and asks y/N
ninetothief hook uninstall  # removes only the ninetothief hooks
```

It adds two hooks (format: https://code.claude.com/docs/en/hooks):

```json
{
  "hooks": {
    "UserPromptSubmit": [{ "hooks": [{ "type": "command", "command": "node \".../ninetothief.js\" hook prompt", "timeout": 10 }] }],
    "Stop":             [{ "hooks": [{ "type": "command", "command": "node \".../ninetothief.js\" hook stop", "timeout": 10 }] }]
  }
}
```

- **UserPromptSubmit** returns at once and prints nothing (stdout of this hook would be added to Claude's context).
  A detached helper waits 15 s (`hook install --delay N`). If Claude is still working then, the game opens (or the open
  window gets a "Claude is thinking" chip). Short answers never open anything.
- **Stop** shows "Claude is done!" in the game, but only if the game was woken for this prompt.
- Your other hooks are kept. A backup is written next to the file (`settings.json.ninetothief.bak`).
- `CLAUDE_CONFIG_DIR` is respected.

## Other agents (Codex, Gemini CLI, Aider, …)

Wrap one-shot runs:

```sh
ninetothief -- codex exec "fix the failing test"
ninetothief -- gemini -p "explain this repo"
ninetothief -- aider --message "add input validation" src/form.py
```

Interactive sessions only "finish" when you quit them, so for those use the agent's own "turn finished" hook if it has
one and call `ninetothief notify done` from it (and `ninetothief notify start` when a turn starts).

## Settings

| | |
| --- | --- |
| `--server <url>`, env `NINETOTHIEF_SERVER`, or `ninetothief config server <url>` | game server (default: the public Nine to Thief server) |
| `--after N` | seconds before the game opens for a wrapped command (default 3) |
| `hook install --delay N` | seconds before the game opens for a Claude prompt (default 15) |
| env `NINETOTHIEF_NO_OPEN=1` | never open a browser (CI, tests) |
| env `NINETOTHIEF_HOME` | where the state file lives (default `~/.ninetothief/`) |

## Privacy

- ninetothief never reads your prompts, Claude's answers, hook stdin, command output or files.
- The only network calls go to the game server: `POST /notify {tok, ev: "start" | "done", ok, src}` and `GET /notify?tok=`
  (how many game windows listen). `tok` is a random id stored in `~/.ninetothief/state.json`; it is also in the game URL so
  your window can subscribe to it. Nothing else is sent, there is no analytics.

## Publishing (owner, later)

1. Set `DEFAULT_SERVER` in `bin/ninetothief.js` and `homepage` in `package.json` to the real server.
2. Pick a license (`UNLICENSED` = all rights reserved; npm accepts it) and check that the name is free: `npm view ninetothief` (a 404 means free). `nine2thief` is a second command inside the same package; `npx nine2thief` would additionally need a tiny alias package with that name (optional).
3. `npm login` (free account), then `npm publish` from this folder. npm is free for public packages.
