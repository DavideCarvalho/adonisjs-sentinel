/**
 * Signal collection of FPScanner (`collectFingerprint`), without the
 * detection rules, the fsid, the nonce and the encryption: the Sentinel
 * server runs the rules and computes the fsid, the client mints a nonce
 * per token.
 */

import { ERROR } from '../../src/fpscanner/utils.js'
import type { FingerprintSignals } from '../../src/fpscanner/types.js'
import { ai } from './signals/ai.js'
import { agents } from '../agents.js'
import { browserExtensions } from './signals/browserExtensions.js'
import { browserFeatures } from './signals/browserFeatures.js'
import { canvas } from './signals/canvas.js'
import { cdp } from './signals/cdp.js'
import { cpuCount } from './signals/cpuCount.js'
import { etsl } from './signals/etsl.js'
import { highEntropyValues } from './signals/highEntropyValues.js'
import { iframe } from './signals/iframe.js'
import { internationalization } from './signals/internationalization.js'
import { keyboard } from './signals/keyboard.js'
import { languages } from './signals/languages.js'
import { maths } from './signals/maths.js'
import { mediaCodecs } from './signals/mediaCodecs.js'
import { mediaQueries } from './signals/mediaQueries.js'
import { memory } from './signals/memory.js'
import { multimediaDevices } from './signals/multimediaDevices.js'
import { navigatorPropertyDescriptors } from './signals/navigatorPropertyDescriptors.js'
import { platform } from './signals/platform.js'
import { playwright } from './signals/playwright.js'
import { plugins } from './signals/plugins.js'
import { screenResolution } from './signals/screenResolution.js'
import { hasSeleniumProperties } from './signals/seleniumProperties.js'
import { toSourceError } from './signals/toSourceError.js'
import { userAgent } from './signals/userAgent.js'
import { webdriver } from './signals/webdriver.js'
import { webdriverWritable } from './signals/webdriverWritable.js'
import { webGL } from './signals/webGL.js'
import { webgpu } from './signals/webgpu.js'
import { worker } from './signals/worker.js'

async function collect<T>(signal: () => T | Promise<T>): Promise<any> {
  try {
    return await signal()
  } catch {
    return ERROR
  }
}

/**
 * Signals an automation driver can attach after the page load. Cheap and
 * synchronous: collected again for every token.
 */
export async function collectLiveSignals() {
  return {
    automation: {
      webdriver: await collect(webdriver),
      webdriverWritable: await collect(webdriverWritable),
      selenium: await collect(hasSeleniumProperties),
      cdp: await collect(cdp),
      playwright: await collect(playwright),
      navigatorPropertyDescriptors: await collect(navigatorPropertyDescriptors),
    },
    agents: (await collect(agents)) as string[] | typeof ERROR,
  }
}

/**
 * The other signals, collected once per page.
 */
export async function collectSignals(): Promise<FingerprintSignals> {
  const [
    live,
    cpu,
    mem,
    plat,
    screen,
    devices,
    queries,
    keyboardLayout,
    ua,
    features,
    pluginList,
    extensions,
    entropy,
    evalLength,
    mathsHash,
    sourceError,
    aiAvailability,
    gl,
    gpu,
    canvasData,
    codecs,
    intl,
    langs,
    iframeData,
    workerData,
  ] = await Promise.all([
    collectLiveSignals(),
    collect(cpuCount),
    collect(memory),
    collect(platform),
    collect(screenResolution),
    collect(multimediaDevices),
    collect(mediaQueries),
    collect(keyboard),
    collect(userAgent),
    collect(browserFeatures),
    collect(plugins),
    collect(browserExtensions),
    collect(highEntropyValues),
    collect(etsl),
    collect(maths),
    collect(toSourceError),
    collect(ai),
    collect(webGL),
    collect(webgpu),
    collect(canvas),
    collect(mediaCodecs),
    collect(internationalization),
    collect(languages),
    collect(iframe),
    collect(worker),
  ])

  return {
    automation: live.automation,
    device: {
      cpuCount: cpu,
      memory: mem,
      platform: plat,
      screenResolution: screen,
      multimediaDevices: devices,
      mediaQueries: queries,
      keyboard: keyboardLayout,
    },
    browser: {
      userAgent: ua,
      features,
      plugins: pluginList,
      extensions,
      highEntropyValues: entropy,
      etsl: evalLength,
      maths: mathsHash,
      toSourceError: sourceError,
      ai: aiAvailability,
    },
    graphics: { webGL: gl, webgpu: gpu, canvas: canvasData },
    codecs,
    locale: { internationalization: intl, languages: langs },
    contexts: { iframe: iframeData, webWorker: workerData },
  }
}
