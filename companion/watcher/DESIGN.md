# Desktop chat app watcher — design note (experimental, off by default)

**Supported path:** the global hotkey (⌥⌘9 on macOS, Ctrl+Alt+9 on Windows/Linux). The Claude, ChatGPT and Perplexity
desktop apps send no "started/finished" signal and have no hooks, so the hotkey is the reliable way.

**What the watcher does:** a single long-lived helper polls every 1.5 s whether the app's window contains a button whose
accessible name is "Stop" (or "Stop generating" / "Stop response" / …). Button present → `start`, gone → `stop`, fed
into the same session tracker as hook events (so the debounce and banner work the same; tool ids `claude-desktop`,
`chatgpt-desktop`, `perplexity-desktop`). Only button names are compared; no conversation text is read.

| | macOS | Windows |
| --- | --- | --- |
| API | Accessibility via System Events (JXA, `osascript -l JavaScript`, `mac-ax.js`) | UI Automation (`win-uia.ps1`, PowerShell) |
| Permission | Accessibility (TCC) for the companion app; incompatible with the Mac App Store sandbox | none |
| Native module | none | none |

**Why not a native AXObserver now:** a real `AXObserverAddNotification` watcher (event-driven, cheap) needs a native addon
(N-API + Objective-C, rebuilt per Electron version and signed). That is heavy for an experimental feature, so this
first version polls instead. Upgrade path: a small Swift helper binary (`ntt-axwatch`) shipped in `extraResources`,
same stdout protocol (`<App> 1|0`), so `index.js` would not change.

**Known limits (why it is "experimental"):**
- Claude desktop is an Electron app: Chromium only exposes its accessibility tree after an assistive client asks for
  it (`AXManualAccessibility`/`AXEnhancedUserInterface`). System Events may see no buttons until then.
- `entireContents()` walks the whole window tree and can take 0.5–3 s on a big chat window (CPU while polling).
- Button labels change between app versions and languages; update `STOP` in both scripts.
- Not tested against the real apps here (none installed in the build environment). The protocol and the
  start/stop mapping are covered by the session tests.
