// Nine to Thief extension: ALL site-specific selectors live here (AI chat sites change their markup often).
// "generating" = CSS selectors of an element that exists only while the answer is being written (usually the Stop button).
// We only ever check whether such an element EXISTS. Message content is never read.
// To fix a broken site: open it, start a long answer, right-click the Stop button > Inspect, add a selector below.
globalThis.MESAI_SITES = globalThis.MESAI_SITES || {
  // the game in Quick Play mode (compact layout)
  gameUrl: 'https://ninetothief.onrender.com/?quick=1&src=ext',
  sites: [
    { id: 'chatgpt', name: 'ChatGPT', hosts: ['chatgpt.com', 'chat.openai.com'],
      generating: ['button[data-testid="stop-button"]', 'button[aria-label="Stop streaming"]', 'button[aria-label*="Stop generating" i]'] },
    { id: 'claude', name: 'Claude', hosts: ['claude.ai'],
      generating: ['button[aria-label="Stop response"]', 'button[aria-label*="Stop" i][data-testid*="stop" i]', 'fieldset button[aria-label*="Stop" i]'] },
    { id: 'gemini', name: 'Gemini', hosts: ['gemini.google.com'],
      generating: ['button[aria-label="Stop response"]', 'button.stop', 'mat-icon[fonticon="stop"]'] },
    { id: 'deepseek', name: 'DeepSeek', hosts: ['chat.deepseek.com'],
      generating: ['div[role="button"] svg rect[width="10"][height="10"]', 'button[aria-label*="Stop" i]'] },
    { id: 'perplexity', name: 'Perplexity', hosts: ['www.perplexity.ai'],
      generating: ['button[aria-label="Stop generating response"]', 'button[aria-label*="Stop" i]'] },
    { id: 'copilot', name: 'Copilot', hosts: ['copilot.microsoft.com'],
      generating: ['button[aria-label="Stop responding"]', 'button[data-testid="stop-button"]'] },
    { id: 'grok', name: 'Grok', hosts: ['grok.com'],
      generating: ['button[aria-label="Stop model response"]', 'button[aria-label*="Stop" i]'] },
    { id: 'mistral', name: 'Le Chat', hosts: ['chat.mistral.ai'],
      generating: ['button[aria-label="Stop generation"]', 'button[aria-label*="Stop" i]'] },
  ],
  // ms the "generating" element must be present before the corner button appears (fast answers don't nag)
  showAfter: 1500,
  // ms it must be gone before we call the answer ready (some sites flicker the button between chunks)
  doneAfter: 900,
};
