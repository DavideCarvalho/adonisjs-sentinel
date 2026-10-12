import type { Fingerprint } from '../types.js'

export function hasCDP(fingerprint: Fingerprint) {
  return fingerprint.signals.automation.cdp === true
}
