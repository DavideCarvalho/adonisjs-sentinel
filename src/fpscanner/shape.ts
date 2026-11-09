/**
 * Expected shape of the signals sent by the Sentinel client (FPScanner
 * signals). The payload comes from the browser, so it is untrusted: every
 * key the rules read must be there, and nothing else is kept.
 */

import { ERROR, INIT, NA, SKIPPED } from './utils.js'
import type { FingerprintSignals } from './types.js'

/** `true` marks a leaf (primitive, or a small array of them). */
type Shape = { [key: string]: Shape | true }

function leaves(...keys: string[]): Shape {
  return Object.fromEntries(keys.map((key) => [key, true]))
}

const SIGNALS: Shape = {
  automation: leaves(
    'webdriver',
    'webdriverWritable',
    'selenium',
    'cdp',
    'playwright',
    'navigatorPropertyDescriptors'
  ),
  device: {
    ...leaves('cpuCount', 'memory', 'platform'),
    screenResolution: leaves(
      'width',
      'height',
      'pixelDepth',
      'colorDepth',
      'availableWidth',
      'availableHeight',
      'innerWidth',
      'innerHeight',
      'hasMultipleDisplays'
    ),
    multimediaDevices: leaves('speakers', 'microphones', 'webcams'),
    mediaQueries: leaves(
      'prefersColorScheme',
      'prefersReducedMotion',
      'prefersReducedTransparency',
      'colorGamut',
      'pointer',
      'anyPointer',
      'hover',
      'anyHover',
      'colorDepth'
    ),
    keyboard: leaves('layout', 'layoutSize'),
  },
  browser: {
    ...leaves('userAgent', 'etsl', 'maths'),
    features: leaves(
      'bitmask',
      'chrome',
      'brave',
      'applePaySupport',
      'opera',
      'serial',
      'attachShadow',
      'caches',
      'webAssembly',
      'buffer',
      'showModalDialog',
      'safari',
      'webkitPrefixedFunction',
      'mozPrefixedFunction',
      'usb',
      'browserCapture',
      'paymentRequestUpdateEvent',
      'pressureObserver',
      'audioSession',
      'selectAudioOutput',
      'barcodeDetector',
      'battery',
      'devicePosture',
      'documentPictureInPicture',
      'eyeDropper',
      'editContext',
      'fencedFrame',
      'sanitizer',
      'otpCredential'
    ),
    plugins: leaves(
      'isValidPluginArray',
      'pluginCount',
      'pluginNamesHash',
      'pluginConsistency1',
      'pluginOverflow'
    ),
    extensions: leaves('bitmask', 'extensions'),
    highEntropyValues: leaves(
      'architecture',
      'bitness',
      'brands',
      'mobile',
      'model',
      'platform',
      'platformVersion',
      'uaFullVersion'
    ),
    toSourceError: leaves('toSourceError', 'hasToSource'),
    ai: leaves('summarizerAvailability', 'summarizerLanguageAvailability'),
  },
  graphics: {
    webGL: leaves('vendor', 'renderer'),
    webgpu: leaves('vendor', 'architecture', 'device', 'description'),
    canvas: leaves('hasModifiedCanvas', 'canvasFingerprint'),
  },
  codecs: leaves(
    'audioCanPlayTypeHash',
    'videoCanPlayTypeHash',
    'audioMediaSourceHash',
    'videoMediaSourceHash',
    'rtcAudioCapabilitiesHash',
    'rtcVideoCapabilitiesHash',
    'hasMediaSource'
  ),
  locale: {
    internationalization: leaves('timezone', 'localeLanguage'),
    languages: leaves('languages', 'language'),
  },
  contexts: {
    iframe: leaves('webdriver', 'userAgent', 'platform', 'memory', 'cpuCount', 'language'),
    webWorker: leaves(
      'webdriver',
      'userAgent',
      'platform',
      'memory',
      'cpuCount',
      'language',
      'vendor',
      'renderer'
    ),
  },
}

const MAX_STRING = 4096
const MAX_ITEMS = 64

function isPrimitive(value: unknown): boolean {
  return (
    value === null ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= MAX_STRING)
  )
}

/**
 * Primitive, or an array of primitives / flat objects of primitives
 * (`userAgentData.brands` is `{ brand, version }[]`).
 */
function isLeaf(value: unknown): boolean {
  if (!Array.isArray(value)) {
    return isPrimitive(value)
  }
  return (
    value.length <= MAX_ITEMS &&
    value.every(
      (item) =>
        isPrimitive(item) ||
        (typeof item === 'object' &&
          !Array.isArray(item) &&
          Object.keys(item).length <= 8 &&
          Object.values(item).every(isPrimitive))
    )
  )
}

function sanitize(shape: Shape, value: unknown): unknown {
  // FPScanner replaces a signal that threw with ERROR, whole groups included
  if (value === ERROR) {
    return ERROR
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return undefined
  }

  const input = value as Record<string, unknown>
  const output: Record<string, unknown> = {}
  for (const [key, child] of Object.entries(shape)) {
    if (!Object.hasOwn(input, key)) {
      return undefined
    }
    const sanitized =
      child === true ? (isLeaf(input[key]) ? input[key] : undefined) : sanitize(child, input[key])
    if (sanitized === undefined) {
      return undefined
    }
    output[key] = sanitized
  }
  return output
}

const MARKERS = new Set<unknown>([ERROR, INIT, NA, SKIPPED])

/**
 * Signals copied as is into the fsid, which ends up in the limiter keys
 * and in every log line: a forged 4 KB timezone would give a 12 KB fsid.
 * A real browser sends an IANA zone and bitmasks of 0 / 1 (or a marker
 * when the signal could not be read).
 */
function hasBoundedFsidParts(signals: FingerprintSignals): boolean {
  // A group that threw is ERROR as a whole, so every level can be a string
  const s = signals as any
  const timezone = s.locale?.internationalization?.timezone
  const bitmasks = [s.browser?.features?.bitmask, s.browser?.extensions?.bitmask]
  return (
    (typeof timezone !== 'string' || timezone.length <= 64) &&
    bitmasks.every(
      (bitmask) =>
        typeof bitmask !== 'string' || MARKERS.has(bitmask) || /^[01]{1,64}$/.test(bitmask)
    )
  )
}

/**
 * Validated copy of the signals, or null.
 */
export function parseSignals(value: unknown): FingerprintSignals | null {
  const signals = sanitize(SIGNALS, value)
  if (typeof signals !== 'object' || signals === null) {
    return null
  }
  return hasBoundedFsidParts(signals as FingerprintSignals) ? (signals as FingerprintSignals) : null
}

/**
 * Share of the leaves that could not be read (ERROR / INIT). A browser
 * fills almost all of them, a forged payload can blank the ones the rules
 * read.
 */
export function unreadableShare(signals: FingerprintSignals): number {
  let total = 0
  let unreadable = 0

  function walk(shape: Shape, value: unknown) {
    for (const [key, child] of Object.entries(shape)) {
      const entry = value === ERROR ? ERROR : (value as Record<string, unknown>)[key]
      if (child === true) {
        total++
        if (entry === ERROR || entry === INIT) unreadable++
      } else {
        walk(child, entry)
      }
    }
  }

  walk(SIGNALS, signals)
  return unreadable / total
}
