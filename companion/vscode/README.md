# Nine to Thief — Play while AI works

Your agent is thinking. Play a 90-second round of **Nine to Thief** (an original 3D party game: act normal, steal stuff,
don't get caught) and get a "✅ finished" banner when the answer is ready.

Works in VS Code, Cursor, Windsurf, Antigravity, Kiro and VSCodium.

## Use it

- Click **🕵️ Play while AI works** in the status bar (or run *Nine to Thief: Play while AI works*).
  If the Nine to Thief Companion app is running, the game opens in its small always-on-top window; otherwise in an editor tab.
- Run **Nine to Thief: Set up AI integrations** once. Tick the tools you use: Copilot (agent mode), Claude Code,
  Cursor, Codex, Gemini CLI, Antigravity, Windsurf/Devin, Kiro, Junie CLI, Goose, opencode, Amp, Cline, Aider.
  Every change is shown as a diff first and backed up; untick a tool to remove exactly what was added.

The extension does not watch the editor's built-in agent by itself; the start/finish signals come from the agent's own
hook files that the setup writes. Automatic opening and the "finished" banner need the companion app (or the
`ninetothief` CLI); the status bar button always works.

## Privacy

The hooks run `ntt-notify`, which throws away the hook input (your prompt and the model's answer) without reading it and
sends only `{tool, event: start|stop|wait, time}` to 127.0.0.1. The extension itself sends nothing anywhere.

## Settings

| Setting | Default | |
| --- | --- | --- |
| `nineToThief.gameUrl` | `https://ninetothief.onrender.com` | game server |
| `nineToThief.showStatusBar` | `true` | show the status bar button |
| `nineToThief.preferCompanion` | `true` | use the companion window when it runs |
