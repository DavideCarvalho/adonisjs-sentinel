/**
 * Expected shape of the signals sent by the Sentinel client (FPScanner
 * signals). The payload comes from the browser, so it is untrusted: every
 * key the rules read must be there, and nothing else is kept.
 */

import { ERROR, INIT } from './utils.js'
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

/**
 * Validated copy of the signals, or null.
 */
export function parseSignals(value: unknown): FingerprintSignals | null {
  const signals = sanitize(SIGNALS, value)
  return typeof signals === 'object' && signals !== null ? (signals as FingerprintSignals) : null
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
