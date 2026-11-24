import { test } from '@japa/runner'
import { readCookie } from '../client/index.js'
import type { SentinelConfigInput } from '../src/types.js'
import {
  KEY,
  USER_AGENT,
  captureLogs,
  createContext,
  createSentinel,
  fingerprintToken,
  protect,
  run,
} from './helpers.js'

async function beacon(
  config: SentinelConfigInput,
  token?: string,
  options: { page?: unknown; userAgent?: string } = {}
) {
  const sentinel = createSentinel({
    fingerprint: { enabled: true, encryptionKey: KEY },
    ...config,
  })
  const ctx = createContext({
    body: { page: options.page ?? '/pricing' },
    headers: {
      'user-agent': options.userAgent ?? USER_AGENT,
      ...(token ? { 'x-fp-token': token } : {}),
    },
  })
  const logs = captureLogs(ctx)
  const reached = await run(protect(sentinel, 'beacon'), ctx)
  return { ctx, logs, reached }
}

test.group('Beacon', () => {
  test('a regular browser: one clean verdict, a 204, no controller', async ({ assert }) => {
    const { ctx, logs, reached } = await beacon({}, await fingerprintToken())

    assert.isFalse(reached)
    assert.equal(ctx.response.getStatus(), 204)
    assert.lengthOf(logs, 1)
    assert.equal(logs[0].level, 'info')
    assert.equal(logs[0].message, '[Sentinel] BEACON clean')
    assert.containSubset(logs[0].fields.sentinel, {
      event: 'beacon',
      verdict: 'clean',
      rules: {},
      page: '/pricing',
    })
    assert.match(logs[0].fields.sentinel.fsid, /^FS1_/)
  })

  test('a bot is never blocked, even in block mode', async ({ assert }) => {
    const token = await fingerprintToken({ signals: (s) => (s.automation.webdriver = true) })
    const { ctx, logs } = await beacon({ mode: 'block' }, token)

    assert.equal(ctx.response.getStatus(), 204)
    // A single line: the verdict, no separate match
    assert.lengthOf(logs, 1)
    assert.equal(logs[0].message, '[Sentinel] BEACON bot hasWebdriver')
    assert.containSubset(logs[0].fields.sentinel, {
      verdict: 'bot',
      rules: { hasWebdriver: 'high' },
    })
    assert.equal(ctx.sentinel!.matches[0].mode, 'count')
  })

  test('only low / medium rules: flagged', async ({ assert }) => {
    const token = await fingerprintToken({
      signals: (s) => (s.locale.internationalization.timezone = 'UTC'),
    })
    const { logs } = await beacon({}, token)

    assert.equal(logs[0].message, '[Sentinel] BEACON flagged hasUTCTimezone')
    assert.deepEqual(logs[0].fields.sentinel.rules, { hasUTCTimezone: 'medium' })
  })

  test('a missing or forged token: invalid, with its reason', async ({ assert }) => {
    const missing = await beacon({})
    assert.equal(missing.logs[0].message, '[Sentinel] BEACON invalid E_FP_TOKEN_MISSING')
    assert.equal(missing.ctx.response.getStatus(), 204)

    const forged = await beacon({}, 'z.bm90LWEtdG9rZW4')
    assert.equal(forged.logs[0].fields.sentinel.reason, 'E_FP_TOKEN_INVALID')
  })

  test('with logging.evidence, the verdict carries the values', async ({ assert }) => {
    const token = await fingerprintToken({ signals: (s) => (s.device.cpuCount = 96) })
    const { logs } = await beacon({ logging: { evidence: true } }, token)

    assert.lengthOf(logs, 1)
    assert.deepEqual(logs[0].fields.sentinel.evidence, {
      hasHighCPUCount: { severity: 'medium', cpuCount: 96 },
    })
  })

  test('the page must be a path, and is cut', async ({ assert }) => {
    const token = async () => fingerprintToken()
    const url = await beacon({}, await token(), { page: 'https://evil.example/x' })
    assert.isUndefined(url.logs[0].fields.sentinel.page)

    const long = await beacon({}, await token(), { page: `/${'a'.repeat(1000)}` })
    assert.lengthOf(long.logs[0].fields.sentinel.page, 256)
  })

  test('without the browser check, a silent 204', async ({ assert }) => {
    const { ctx, logs } = await beacon({ fingerprint: { enabled: false } })

    assert.equal(ctx.response.getStatus(), 204)
    assert.lengthOf(logs, 0)
  })

  test('a flood in count mode: one match line instead of the verdict', async ({ assert }) => {
    const sentinel = createSentinel({
      mode: 'count',
      fingerprint: { enabled: true, encryptionKey: KEY },
      beacon: { maxPerIp: 2 },
    })
    const send = async () => {
      const ctx = createContext({
        body: { page: '/' },
        headers: { 'user-agent': USER_AGENT, 'x-fp-token': await fingerprintToken() },
      })
      const logs = captureLogs(ctx)
      await run(protect(sentinel, 'beacon'), ctx)
      return { ctx, logs }
    }
    await send()
    await send()
    const { ctx, logs } = await send()

    assert.equal(ctx.response.getStatus(), 204)
    assert.lengthOf(logs, 1)
    assert.equal(logs[0].level, 'info')
    assert.equal(
      logs[0].message,
      '[Sentinel] COUNT beacon E_TOO_MANY_ATTEMPTS (would have blocked)'
    )
    assert.containSubset(logs[0].fields.sentinel, { rule: 'beacon', limit: 'ip', mode: 'count' })
    // The token is not read: it would store a nonce
    assert.notExists(ctx.sentinel!.fingerprint)
  })

  test('a flood in block mode: a bare 429 before the token is read', async ({ assert }) => {
    const sentinel = createSentinel({
      fingerprint: { enabled: true, encryptionKey: KEY },
      beacon: { mode: 'block', maxPerIp: 1 },
    })
    const token = await fingerprintToken()
    const send = async (ip = '203.0.113.7') => {
      const ctx = createContext({
        ip,
        body: { page: '/' },
        headers: { 'user-agent': USER_AGENT, 'x-fp-token': token },
      })
      const logs = captureLogs(ctx)
      await run(protect(sentinel, 'beacon'), ctx)
      return { ctx, logs }
    }
    await send()
    // Same token again: a replay if it were read
    const { ctx, logs } = await send()

    assert.equal(ctx.response.getStatus(), 429)
    assert.isAbove(Number(ctx.response.getHeader('Retry-After')), 0)
    assert.isUndefined(ctx.sentinel!.fingerprint)
    assert.isUndefined(ctx.sentinel!.matches.find((m) => m.rule === 'fingerprint'))
    assert.lengthOf(logs, 1)
    assert.equal(logs[0].level, 'warn')
    assert.equal(logs[0].message, '[Sentinel] BLOCK beacon E_TOO_MANY_ATTEMPTS')

    // Other IPs are not affected
    const other = await send('198.51.100.1')
    assert.equal(other.ctx.response.getStatus(), 204)
  })

  test('the beacon counter can be turned off', async ({ assert }) => {
    for (let i = 0; i < 3; i++) {
      const { ctx } = await beacon(
        { beacon: { mode: 'block', maxPerIp: false } },
        await fingerprintToken()
      )
      assert.equal(ctx.response.getStatus(), 204)
    }
  })

  test('readCookie reads the XSRF token of AdonisJS', ({ assert }) => {
    const cookies = 'theme=dark; XSRF-TOKEN=abc%3D%3D.def; other=1'
    assert.equal(readCookie(cookies, 'XSRF-TOKEN'), 'abc==.def')
    assert.isUndefined(readCookie(cookies, 'missing'))
  })
})
