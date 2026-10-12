import type { Fingerprint } from '../types.js'

export function hasSeleniumProperty(fingerprint: Fingerprint) {
  return !!fingerprint.signals.automation.selenium
}
