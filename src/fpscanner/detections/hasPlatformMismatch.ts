import type { Fingerprint } from '../types.js'
import { ERROR, NA } from '../utils.js'

export function hasPlatformMismatch(fingerprint: Fingerprint) {
  const platform = fingerprint.signals.device.platform
  const userAgent = fingerprint.signals.browser.userAgent
  const highEntropyPlatform = fingerprint.signals.browser.highEntropyValues.platform

  if (userAgent.includes('Mac') && (platform.includes('Win') || platform.includes('Linux'))) {
    return true
  }

  if (userAgent.includes('Windows') && (platform.includes('Mac') || platform.includes('Linux'))) {
    return true
  }

  if (userAgent.includes('Linux') && (platform.includes('Mac') || platform.includes('Win'))) {
    return true
  }

  // Check applied only if highEntropyPlatform is not ERROR or NA
  if (highEntropyPlatform !== ERROR && highEntropyPlatform !== NA) {
    if (
      highEntropyPlatform.includes('Mac') &&
      (platform.includes('Win') || platform.includes('Linux'))
    ) {
      return true
    }

    if (
      highEntropyPlatform.includes('Windows') &&
      (platform.includes('Mac') || platform.includes('Linux'))
    ) {
      return true
    }

    if (
      highEntropyPlatform.includes('Linux') &&
      (platform.includes('Mac') || platform.includes('Win'))
    ) {
      return true
    }
  }

  return false
}
