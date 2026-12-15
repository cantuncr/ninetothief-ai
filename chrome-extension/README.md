# Nine to Thief: Play While You Wait (Chrome extension, MV3)

While ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Copilot, Grok or Le Chat is writing an answer, a small
**"Play while you wait"** button appears in the corner. Click it: a small panel (480x320, resizable, ⤢ bigger, ⧉ pop out)
opens the game in Quick Shift mode (90-second drop-in rounds with other people who are waiting too).
When the answer is finished, the game shows **"Answer ready"** (dismiss with "Got it" or Esc) and the panel bar turns green.

## Load it unpacked (development)

1. Set `gameUrl` in `sites.js` to the game server (default is a placeholder: `https://ninetothief.onrender.com/?quick=1&src=ext`).
   For a local server: `http://localhost:8080/?quick=1&src=ext`.
2. Chrome → `chrome://extensions` → turn on **Developer mode** (top right).
3. **Load unpacked** → pick this `tools/extension` folder.
4. Open e.g. chatgpt.com, ask for something long. After ~1.5 s of "generating" the corner button appears.

Edit files, then press the ↻ reload icon on the extension card and reload the chat tab.

## When a site breaks

All site selectors are in **`sites.js`**. Each site lists CSS selectors for an element that exists only while the answer
is being generated (normally the Stop button). Fix: open the site, start a long answer, right-click the Stop button →
Inspect, add a selector (prefer `aria-label` / `data-testid`). `showAfter` / `doneAfter` tune the debounce.

## Test page

`test/generating.html` is a fake chat whose Stop button (`data-testid="stop-button"`) exists for N seconds.
To use it manually, add its address (e.g. `http://localhost:9612/*`) to both `matches` lists in `manifest.json` and a
site entry `{ id: 'chatgpt', hosts: ['localhost'], generating: ['button[data-testid="stop-button"]'] }` to `sites.js`
(do not ship that). The automated test (Playwright, bundled Chromium) does exactly this on a temporary copy.

## Permissions & privacy

- **No `permissions` at all.** Only content scripts on the listed AI chat sites, plus `panel.html` as a web-accessible page.
- The content script only checks whether the site's Stop/generating element **exists**. It never reads prompts, answers or
  any other page text, and it sends nothing to any server. No analytics, no storage.
- The game itself runs from the game server inside the panel (an iframe) and only receives two messages from the extension:
  `{type:'mesai:generating', src:'<site id>'}` and `{type:'mesai:answer-ready', src:'<site id>'}`.
- Short privacy text for the store listing: *"This extension does not collect, store or transmit any personal data or page
  content. It detects only whether an AI chat page is currently generating (by the presence of its Stop button) to show a
  game button and an 'answer ready' notice."*

## Publishing (owner, later)

1. Chrome Web Store developer account: **one-time $5** fee (https://chrome.google.com/webstore/devconsole).
2. Add icons (16/48/128 px PNG, `"icons"` in manifest.json) and store screenshots (1280x800).
3. Zip the folder contents without `test/` and upload. Fill in the privacy tab with the text above (single purpose:
   "show a mini game while an AI answer is generating"; no remote code; no data collection).
4. Edge Add-ons accepts the same zip (free). Firefox would need small manifest changes (`browser_specific_settings`).
