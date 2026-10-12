import type { Fingerprint } from '../types.js'

export function hasWebdriver(fingerprint: Fingerprint) {
  return fingerprint.signals.automation.webdriver === true
}
