# Chrome Web Store / Edge Add-ons listing

**Name:** Nine to Thief: Play While AI Writes
**Category:** Fun (Games)  ·  **Language:** English (+ Turkish locale)

**Summary (132 chars max):**
While ChatGPT, Claude or Gemini writes its answer, play a 90-second heist. A tap tells you when the answer is ready.

**Description:**
Your AI is thinking. Steal the fridge.

Nine to Thief is a free 3D party game: bean office workers, hidden thieves who must act normal, and a hidden hunter watching everyone. This extension adds a small "Play while you wait" button to AI chat sites while an answer is being written. Click it and a 90-second Quick Shift round opens in a corner panel. When the answer is ready, the game tells you — finish the heist or jump back.

• Works on ChatGPT, Claude, Gemini, DeepSeek, Perplexity, Copilot, Grok and Le Chat
• Only shows up when an answer takes more than a moment — fast answers never nag you
• Hide it per tab with one click, or pick the sites it shows up on
• Settings: open the game by itself, "ding" when the answer is ready, delay, window size
• Shortcut Alt+Shift+9 opens the game anywhere
• Free, no sign-up, no ads

Privacy: the extension never reads your chats. It only checks whether the site's "stop generating" button is on screen. Only the "storage" permission (to remember your settings), no tracking. Source code: https://github.com/cantuncr/ninetothief-ai

Not affiliated with OpenAI, Anthropic, Google or any other AI company. Product names belong to their owners.

**Single purpose:** Show a button that opens a short game while an AI chat site is generating an answer, and tell the user when the answer is ready.

**Host permission justification (content script matches):** The content script must run on these AI chat sites to detect whether the site's own "stop generating" button is present (an element-exists check only). It reads no page text or user data.

**Permission justification — storage:** Saves the user's own preferences (which sites, auto-open, sound, delay, window size) with chrome.storage.sync. Nothing about visited pages is stored.

**Remote code:** No. The game opens in an iframe/window pointing at https://ninetothief.onrender.com; the extension itself executes only its packaged scripts.

**Data usage:** Collects none of the listed data types. Not sold, not used for unrelated purposes, not used for creditworthiness.

**Privacy policy URL:** https://ninetothief.onrender.com/landing/privacy.html
**Homepage:** https://ninetothief.onrender.com/landing/
**Support:** https://github.com/cantuncr/ninetothief-ai/issues

Assets in this folder: screenshot-1..5.png (1280×800), promo-small-440x280.png, promo-marquee-1400x560.png. Icon: ../icons/icon-128.png.
