import { INIT, ERROR, setObjectValues, NA } from '../../../src/fpscanner/utils.js'

// We can add more feature checks in the future like https://developer.mozilla.org/en-US/docs/Web/API/Translator_and_Language_Detector_APIs
// However, they currently display a message in the console, so we will not use them for now.

function isOpera(): boolean {
  return typeof (window as any).opr !== 'undefined'
}

// On a fresh Chrome profile, availability() can also never settle (upstream PR #88).
export const SUMMARIZER_TIMEOUT_MS = 1000

function availability(options?: object): Promise<string> {
  let timeoutId: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timeoutId = setTimeout(() => reject(new Error('Summarizer timeout')), SUMMARIZER_TIMEOUT_MS)
  })
  return Promise.race([(window as any).Summarizer.availability(options), timeout]).finally(() =>
    clearTimeout(timeoutId)
  )
}

export async function ai() {
  const aiResults = {
    summarizerAvailability: INIT,
    summarizerLanguageAvailability: INIT,
  }

  // Opera exposes Summarizer but availability() never settles, hanging the entire collection.
  if ('Summarizer' in window && !isOpera()) {
    try {
      aiResults.summarizerAvailability = await availability()
      aiResults.summarizerLanguageAvailability = await availability({
        expectedInputLanguages: [navigator.language],
      })
    } catch (error) {
      setObjectValues(aiResults, ERROR)
    }
  } else {
    setObjectValues(aiResults, NA)
  }

  return aiResults
}
