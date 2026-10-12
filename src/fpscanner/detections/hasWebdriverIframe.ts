import type { Fingerprint } from '../types.js'

export function hasWebdriverIframe(fingerprint: Fingerprint) {
  return fingerprint.signals.contexts.iframe.webdriver === true
}
