# Privacy — Nine to Thief Companion, ntt-notify, the Claude Code plugin and the VS Code extension

**Short version:** we learn *that* your AI tool started, finished or needs you. We never see *what* you asked or what
it answered.

## What is collected

| Data | Where it goes | Why |
| --- | --- | --- |
| Tool name (e.g. `claude`), event (`start`/`stop`/`wait`), timestamp, optional session id you pass yourself | `127.0.0.1` only (the companion on your computer) | open the game, show "finished" |
| Same events, written as `{at, tool, event, session}` | `~/.ntt/events.log` on your computer | "last event" in the tray / settings |
| Only without the companion, if you ran `ninetothief setup`: a random token + `start`/`done` + tool name | the game server's `/notify` endpoint | tell an open game window that your tool finished |

Nothing else. No analytics, no accounts, no crash reporting.

## What is never read

AI tools hand their hooks a JSON payload that contains your **prompt**, the **model's answer** and a **transcript path**.
`ntt-notify` reads those bytes from stdin only to throw them away (so the tool's pipe does not break). They are never
parsed, stored, logged or sent. The Claude Code plugin, the opencode/Amp plugins and the Cline scripts use the same
`ntt-notify`; the opencode/Amp plugins look only at the event *type* (`session.idle`, `agent.end`, …), never its content.
The experimental desktop watcher compares only the *names of buttons* ("Stop") and reads no conversation text.

## Local security

- The listener binds to `127.0.0.1` only and requires a random token from `~/.ntt/companion.json` (file mode 0600).
- Requests from web pages are refused (non-loopback `Host`, or any `Origin` header), so a website cannot fake events.
- Request bodies are capped at 2 KB and filtered to the four allowed fields.

## Files we change

Only the hook/config files you approve, after showing you the exact diff. A backup (`<file>.ntt.bak`) is written first;
`ninetothief uninstall --all` (or unticking a tool) restores the original byte-for-byte if you have not edited the file
since, and otherwise removes exactly our entries (they all contain `ntt-notify`). Our own files live in `~/.ntt/`.

## The game

The game window loads the game from the game server you configure (default: the official server). In-game data
(name, wallet, settings) stays in that page's browser storage; online play is described in the game's own privacy notes.

Contact: CTSS LLC.
