import type { Fingerprint } from '../types.js'
import { usableString } from '../utils.js'

export function hasMismatchPlatformIframe(fingerprint: Fingerprint) {
  const devicePlatform = usableString(fingerprint.signals.device.platform)
  const iframePlatform = usableString(fingerprint.signals.contexts.iframe.platform)

  if (devicePlatform === undefined || iframePlatform === undefined) {
    return false
  }

  return devicePlatform !== iframePlatform
}
