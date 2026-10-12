import type { Fingerprint } from '../types.js'

export function hasPlaywright(fingerprint: Fingerprint) {
  return fingerprint.signals.automation.playwright === true
}
