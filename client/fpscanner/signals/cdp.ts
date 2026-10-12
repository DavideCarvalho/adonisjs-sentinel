import { ERROR } from '../../../src/fpscanner/utils.js'

export function cdp() {
  try {
    let wasAccessed = false
    const originalPrepareStackTrace = (Error as any).prepareStackTrace
    ;(Error as any).prepareStackTrace = function () {
      wasAccessed = true
      return originalPrepareStackTrace
    }
    const err = new Error('')
    // Sentinel: console.debug instead of console.log, so visitors do not get an
    // Error in their console. CDP still serializes it (Runtime.consoleAPICalled).
    console.debug(err)

    return wasAccessed
  } catch (e) {
    return ERROR
  }
}
