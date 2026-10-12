/**
 * FPScanner fsid (`generateFingerprintScannerId`), computed on the server
 * from the validated signals. Same algorithm as FPScanner 1.0.8, so ids
 * stay comparable with the ones of an app using FPScanner directly.
 */

import { ERROR, hashCode } from './utils.js'
import { hasContextMismatch } from './detections/hasContextMismatch.js'
import type { FastBotDetectionDetails, Fingerprint, FingerprintSignals } from './types.js'

export function fingerprintId(signals: FingerprintSignals, det: FastBotDetectionDetails): string {
  const fingerprint = { signals } as Fingerprint
  try {
    const s = signals
    const version = 'FS1'

    // Section 2: Detection bitmask - all 21 fastBotDetectionDetails booleans
    // Order matches FastBotDetectionDetails interface for consistency
    const detBitmask = [
      det.headlessChromeScreenResolution.detected,
      det.hasWebdriver.detected,
      det.hasWebdriverWritable.detected,
      det.hasSeleniumProperty.detected,
      det.hasCDP.detected,
      det.hasPlaywright.detected,
      det.hasImpossibleDeviceMemory.detected,
      det.hasHighCPUCount.detected,
      det.hasMissingChromeObject.detected,
      det.hasWebdriverIframe.detected,
      det.hasWebdriverWorker.detected,
      det.hasMismatchWebGLInWorker.detected,
      det.hasMismatchPlatformIframe.detected,
      det.hasMismatchPlatformWorker.detected,
      det.hasSwiftshaderRenderer.detected,
      det.hasUTCTimezone.detected,
      det.hasMismatchLanguages.detected,
      det.hasInconsistentEtsl.detected,
      det.hasBotUserAgent.detected,
      det.hasGPUMismatch.detected,
      det.hasPlatformMismatch.detected,
      // Add other detection rules output here
    ]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const detSection = detBitmask

    // Section 3: Automation - bitmask + hash of non-boolean fields
    const autoBitmask = [
      s.automation.webdriver === true,
      s.automation.webdriverWritable === true,
      s.automation.selenium === true,
      s.automation.cdp === true,
      s.automation.playwright === true,
    ]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const autoHash = hashCode(String(s.automation.navigatorPropertyDescriptors)).slice(0, 4)
    const autoSection = `${autoBitmask}h${autoHash}`

    // Section 4: Device - screen dims + cpu + mem + bitmask + hash
    const width =
      typeof s.device.screenResolution.width === 'number' ? s.device.screenResolution.width : 0
    const height =
      typeof s.device.screenResolution.height === 'number' ? s.device.screenResolution.height : 0
    const cpu =
      typeof s.device.cpuCount === 'number' ? String(s.device.cpuCount).padStart(2, '0') : '00'
    const mem =
      typeof s.device.memory === 'number'
        ? String(Math.round(s.device.memory)).padStart(2, '0')
        : '00'
    const devBitmask = [
      s.device.screenResolution.hasMultipleDisplays === true,
      s.device.mediaQueries.prefersReducedMotion === true,
      s.device.mediaQueries.prefersReducedTransparency === true,
      s.device.mediaQueries.hover === true,
      s.device.mediaQueries.anyHover === true,
    ]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const devStr = [
      s.device.platform,
      s.device.screenResolution.pixelDepth,
      s.device.screenResolution.colorDepth,
      s.device.multimediaDevices.speakers,
      s.device.multimediaDevices.microphones,
      s.device.multimediaDevices.webcams,
      s.device.mediaQueries.prefersColorScheme,
      s.device.mediaQueries.colorGamut,
      s.device.mediaQueries.pointer,
      s.device.mediaQueries.anyPointer,
      s.device.mediaQueries.colorDepth,
      s.device.keyboard.layout,
      s.device.keyboard.layoutSize,
    ]
      .map((v) => String(v))
      .join('|')
    const devHash = hashCode(devStr).slice(0, 6)
    const devSection = `${width}x${height}c${cpu}m${mem}b${devBitmask}h${devHash}`

    // Section 5: Browser - use existing bitmasks + plugins bitmask + hash
    const featuresBitmask =
      typeof s.browser.features.bitmask === 'string' ? s.browser.features.bitmask : '0'.repeat(29)
    const extensionsBitmask =
      typeof s.browser.extensions.bitmask === 'string'
        ? s.browser.extensions.bitmask
        : '0'.repeat(8)
    const pluginsBitmask = [
      s.browser.plugins.isValidPluginArray === true,
      s.browser.plugins.pluginConsistency1 === true,
      s.browser.plugins.pluginOverflow === true,
      s.browser.toSourceError.hasToSource === true,
    ]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const brwStr = [
      s.browser.userAgent,
      s.browser.etsl,
      s.browser.maths,
      s.browser.plugins.pluginCount,
      s.browser.plugins.pluginNamesHash,
      s.browser.toSourceError.toSourceError,
      s.browser.highEntropyValues.architecture,
      s.browser.highEntropyValues.bitness,
      s.browser.highEntropyValues.platform,
      s.browser.highEntropyValues.platformVersion,
      s.browser.highEntropyValues.uaFullVersion,
      s.browser.highEntropyValues.mobile,
      s.browser.ai.summarizerAvailability,
      s.browser.ai.summarizerLanguageAvailability,
    ]
      .map((v) => String(v))
      .join('|')
    const brwHash = hashCode(brwStr).slice(0, 6)
    const brwSection = `f${featuresBitmask}e${extensionsBitmask}p${pluginsBitmask}h${brwHash}`

    // Section 6: Graphics - bitmask + hash
    const gfxBitmask = [s.graphics.canvas.hasModifiedCanvas === true]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const gfxStr = [
      s.graphics.webGL.vendor,
      s.graphics.webGL.renderer,
      s.graphics.webgpu.vendor,
      s.graphics.webgpu.architecture,
      s.graphics.webgpu.device,
      s.graphics.webgpu.description,
      s.graphics.canvas.canvasFingerprint,
    ]
      .map((v) => String(v))
      .join('|')
    const gfxHash = hashCode(gfxStr).slice(0, 6)
    const gfxSection = `${gfxBitmask}h${gfxHash}`

    // Section 7: Codecs - bitmask + hash of all codec hashes
    const codBitmask = [s.codecs.hasMediaSource === true].map((b) => (b ? '1' : '0')).join('')
    const codStr = [
      s.codecs.audioCanPlayTypeHash,
      s.codecs.videoCanPlayTypeHash,
      s.codecs.audioMediaSourceHash,
      s.codecs.videoMediaSourceHash,
      s.codecs.rtcAudioCapabilitiesHash,
      s.codecs.rtcVideoCapabilitiesHash,
    ]
      .map((v) => String(v))
      .join('|')
    const codHash = hashCode(codStr).slice(0, 6)
    const codSection = `${codBitmask}h${codHash}`

    // Section 8: Locale - language code + count + timezone + hash
    const primaryLang =
      typeof s.locale.languages.language === 'string'
        ? s.locale.languages.language.slice(0, 2).toLowerCase()
        : 'xx'
    const langCount = Array.isArray(s.locale.languages.languages)
      ? s.locale.languages.languages.length
      : 0
    // Sanitize timezone: replace / and spaces with - for fingerprint compatibility
    const rawTimezone =
      typeof s.locale.internationalization.timezone === 'string'
        ? s.locale.internationalization.timezone
        : 'unknown'
    const sanitizedTimezone = rawTimezone.replace(/[\/\s]/g, '-')
    const locStr = [
      s.locale.internationalization.timezone,
      s.locale.internationalization.localeLanguage,
      Array.isArray(s.locale.languages.languages)
        ? s.locale.languages.languages.join(',')
        : s.locale.languages.languages,
      s.locale.languages.language,
    ]
      .map((v) => String(v))
      .join('|')
    const locHash = hashCode(locStr).slice(0, 4)
    const locSection = `${primaryLang}${langCount}t${sanitizedTimezone}_h${locHash}`

    // Section 9: Contexts - mismatch bitmask + hash of all context signals
    const ctxBitmask = [
      hasContextMismatch(fingerprint, 'iframe'),
      hasContextMismatch(fingerprint, 'worker'),
      s.contexts.iframe.webdriver === true,
      s.contexts.webWorker.webdriver === true,
    ]
      .map((b) => (b ? '1' : '0'))
      .join('')
    const ctxStr = [
      s.contexts.iframe.userAgent,
      s.contexts.iframe.platform,
      s.contexts.iframe.memory,
      s.contexts.iframe.cpuCount,
      s.contexts.iframe.language,
      s.contexts.webWorker.userAgent,
      s.contexts.webWorker.platform,
      s.contexts.webWorker.memory,
      s.contexts.webWorker.cpuCount,
      s.contexts.webWorker.language,
      s.contexts.webWorker.vendor,
      s.contexts.webWorker.renderer,
    ]
      .map((v) => String(v))
      .join('|')
    const ctxHash = hashCode(ctxStr).slice(0, 6)
    const ctxSection = `${ctxBitmask}h${ctxHash}`

    return [
      version,
      detSection,
      autoSection,
      devSection,
      brwSection,
      gfxSection,
      codSection,
      locSection,
      ctxSection,
    ].join('_')
  } catch {
    return ERROR
  }
}
