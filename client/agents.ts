/**
 * Sentinel addition (not in FPScanner): AI agents and agentic browsers,
 * found by the elements or globals they inject in the page. The markers
 * change with the agents, keep them in sync with each release.
 */
const AGENT_MARKERS: [agent: string, found: () => boolean][] = [
  ['claude', () => document.getElementById('claude-agent-animation-styles') !== null],
  ['codex', () => document.getElementById('codex-agent-overlay-root') !== null],
  ['comet', () => document.getElementById('pplx-agent-0_0-overlay-stop-button') !== null],
  [
    'browser-use',
    () =>
      document.querySelector(
        '[data-browser-use-highlight],[data-browser-use-interaction-highlight],[data-browser-use-coordinate-highlight]'
      ) !== null,
  ],
  ['stagehand', () => '__stagehandV3__' in window],
  [
    'thunderbit',
    () =>
      document.getElementById('thunderbit-crx-scout-overlay') !== null ||
      document.getElementById('thunderbit-crx-side-bar') !== null,
  ],
  [
    'fellou',
    () =>
      'FELLOU_PARTITION' in window ||
      '__FELLOU_TAB_ID__' in window ||
      'FELLOU_WEBVIEW_PRELOAD_PATH' in window,
  ],
  ['genspark', () => 'genspark' in navigator],
]

export function agents(): string[] {
  return AGENT_MARKERS.filter(([, found]) => {
    try {
      return found()
    } catch {
      return false
    }
  }).map(([agent]) => agent)
}
