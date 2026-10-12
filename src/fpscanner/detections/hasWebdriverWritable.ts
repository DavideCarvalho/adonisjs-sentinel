import type { Fingerprint } from '../types.js'

export function hasWebdriverWritable(fingerprint: Fingerprint) {
  return fingerprint.signals.automation.webdriverWritable === true
}
