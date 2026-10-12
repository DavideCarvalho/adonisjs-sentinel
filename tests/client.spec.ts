import { test } from '@japa/runner'
import { encryptPayload } from '../client/token.js'
import { SUMMARIZER_TIMEOUT_MS, ai } from '../client/fpscanner/signals/ai.js'
import { parseFingerprint } from '../src/fingerprint.js'
import { KEY, browserSignals } from './helpers.js'

test.group('Browser client', () => {
  test('tokens of the client are read by the server', async ({ assert }) => {
    const payload = {
      time: Date.now(),
      nonce: '0123456789abcdef0123456789abcdef',
      agents: ['claude'],
      signals: browserSignals((s) => (s.locale.languages.languages = ['fr-FR', 'é_🙂'])),
    }
    // Unknown fields are dropped
    const token = await encryptPayload({ ...payload, extra: true } as typeof payload, KEY)

    assert.match(token, /^z\./)
    assert.deepEqual(parseFingerprint(token, KEY), payload)
  })

  test('compresses the signals to fit in a header', async ({ assert }) => {
    const token = await encryptPayload(
      { time: Date.now(), nonce: 'a'.repeat(32), agents: [], signals: browserSignals() },
      KEY
    )
    // nginx rejects header lines above 8 KB by default
    assert.isBelow(token.length, 4096)
  })

  test('falls back to plain JSON without CompressionStream', async ({ assert, cleanup }) => {
    const original = globalThis.CompressionStream
    ;(globalThis as any).CompressionStream = undefined
    cleanup(() => {
      globalThis.CompressionStream = original
    })

    const payload = {
      time: Date.now(),
      nonce: 'b'.repeat(32),
      agents: [],
      signals: browserSignals(),
    }
    const token = await encryptPayload(payload, KEY)

    assert.match(token, /^j\./)
    assert.deepEqual(parseFingerprint(token, KEY), payload)
  })

  test('refuses an empty key', async ({ assert }) => {
    await assert.rejects(
      () => encryptPayload({ time: 0, nonce: 'x', agents: [], signals: browserSignals() }, ''),
      /must not be empty/
    )
  })
})

test.group('Browser client | Summarizer', (group) => {
  group.each.setup(() => {
    const originalWindow = (globalThis as any).window
    return () => {
      ;(globalThis as any).window = originalWindow
    }
  })

  test('keeps the values of availability()', async ({ assert }) => {
    ;(globalThis as any).window = { Summarizer: { availability: async () => 'available' } }

    assert.deepEqual(await ai(), {
      summarizerAvailability: 'available',
      summarizerLanguageAvailability: 'available',
    })
  })

  test('gives up when availability() never settles', async ({ assert }) => {
    ;(globalThis as any).window = { Summarizer: { availability: () => new Promise(() => {}) } }

    const start = Date.now()
    assert.deepEqual(await ai(), {
      summarizerAvailability: 'ERROR',
      summarizerLanguageAvailability: 'ERROR',
    })
    assert.isBelow(Date.now() - start, SUMMARIZER_TIMEOUT_MS + 500)
  })
})
