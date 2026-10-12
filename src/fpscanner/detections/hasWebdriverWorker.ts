import type { Fingerprint } from '../types.js'

export function hasWebdriverWorker(fingerprint: Fingerprint) {
  return fingerprint.signals.contexts.webWorker.webdriver === true
}
