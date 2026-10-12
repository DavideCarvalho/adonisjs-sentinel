import type { Fingerprint } from '../types.js'

export function hasImpossibleDeviceMemory(fingerprint: Fingerprint) {
  if (typeof fingerprint.signals.device.memory !== 'number') {
    return false
  }

  return fingerprint.signals.device.memory > 32 || fingerprint.signals.device.memory < 0.25
}
