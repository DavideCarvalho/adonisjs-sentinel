import type { Fingerprint } from '../types.js'

export function hasUTCTimezone(fingerprint: Fingerprint) {
  return fingerprint.signals.locale.internationalization.timezone === 'UTC'
}
