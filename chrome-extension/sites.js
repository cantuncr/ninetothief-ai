// Nine to Thief extension: ALL site-specific selectors live here (AI chat sites change their markup often).
// "generating" = CSS selectors of an element that exists only while the answer is being written (usually the Stop button).
// We only ever check whether such an element EXISTS. Message content is never read.
// To fix a broken site: open it, start a long answer, right-click the Stop button > Inspect, add a selector below.
globalThis.MESAI_SITES = globalThis.MESAI_SITES || {
  // the game in Quick Play mode (compact layout). TODO(owner): the real server address
  gameUrl: 'https://ninetothief.onrender.com/?quick=1&src=ext',
  sites: [
    { id: 'chatgpt', hosts: ['chatgpt.com', 'chat.openai.com'],
      generating: ['button[data-testid="stop-button"]', 'button[aria-label="Stop streaming"]', 'button[aria-label*="Stop generating" i]'] },
    { id: 'claude', hosts: ['claude.ai'],
      generating: ['button[aria-label="Stop response"]', 'button[aria-label*="Stop" i][data-testid*="stop" i]', 'fieldset button[aria-label*="Stop" i]'] },
    { id: 'gemini', hosts: ['gemini.google.com'],
      generating: ['button[aria-label="Stop response"]', 'button.stop', 'mat-icon[fonticon="stop"]'] },
    { id: 'deepseek', hosts: ['chat.deepseek.com'],
      generating: ['div[role="button"] svg rect[width="10"][height="10"]', 'button[aria-label*="Stop" i]'] },
    { id: 'perplexity', hosts: ['www.perplexity.ai'],
      generating: ['button[aria-label="Stop generating response"]', 'button[aria-label*="Stop" i]'] },
    { id: 'copilot', hosts: ['copilot.microsoft.com'],
      generating: ['button[aria-label="Stop responding"]', 'button[data-testid="stop-button"]'] },
    { id: 'grok', hosts: ['grok.com'],
      generating: ['button[aria-label="Stop model response"]', 'button[aria-label*="Stop" i]'] },
    { id: 'mistral', hosts: ['chat.mistral.ai'],
      generating: ['button[aria-label="Stop generation"]', 'button[aria-label*="Stop" i]'] },
  ],
  // ms the "generating" element must be present before the corner button appears (fast answers don't nag)
  showAfter: 1500,
  // ms it must be gone before we call the answer ready (some sites flicker the button between chunks)
  doneAfter: 900,
};
