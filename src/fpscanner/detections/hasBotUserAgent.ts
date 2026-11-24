import type { Fingerprint } from '../types.js'

export function hasBotUserAgent(fingerprint: Fingerprint) {
  const userAgents = [
    fingerprint.signals.browser.userAgent,
    fingerprint.signals.contexts.iframe.userAgent,
    fingerprint.signals.contexts.webWorker.userAgent,
  ]

  // Not "bot" in CUBOT, a phone brand
  return userAgents.some((userAgent) => /(?<!cu)bot|headless/i.test(userAgent))
}
