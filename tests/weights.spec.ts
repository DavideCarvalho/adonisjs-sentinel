import { test } from '@japa/runner'
import { E_TOO_MANY_ATTEMPTS } from '../src/errors.js'
import type { Sentinel } from '../src/sentinel.js'
import type { SentinelConfigInput } from '../src/types.js'
import { KEY, createContext, createSentinel, fingerprintToken, run, protect } from './helpers.js'

/**
 * Browser check in count mode: suspicious requests go through, but cost more.
 */
function setup(config: SentinelConfigInput = {}) {
  return createSentinel({
    ...config,
    login: { maxAttemptsPerAccountAndIp: 5, ...config.login },
    fingerprint: { enabled: true, encryptionKey: KEY, mode: 'count' },
  })
}

function login(sentinel: Sentinel, headers: Record<string, string> = {}, status = 400) {
  const ctx = createContext({ body: { email: 'jane@example.com' }, headers })
  return run(protect(sentinel, 'login'), ctx, (c) => c.response.status(status))
}

const bot = async () => ({
  'x-fp-token': await fingerprintToken({ signals: (s) => (s.automation.webdriver = true) }),
})

test.group('Weights', () => {
  test('a regular browser keeps its 5 attempts', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 5; i++) {
      assert.isTrue(await login(sentinel, { 'x-fp-token': await fingerprintToken() }))
    }
    const error = await login(sentinel, { 'x-fp-token': await fingerprintToken() }).catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('a missing browser token costs 3 points', async ({ assert }) => {
    const sentinel = setup()
    assert.isTrue(await login(sentinel))

    const error = await login(sentinel).catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('an automated browser costs 5 points, capped to keep one attempt', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerAccountAndIp: 3 } })
    assert.isTrue(await login(sentinel, await bot()))

    const error = await login(sentinel, await bot()).catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('a successful login gives the weighted points back', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerIp: 10 } })
    for (let i = 0; i < 10; i++) {
      assert.isTrue(await login(sentinel, {}, 200))
    }
  })

  test('weights are configurable', async ({ assert }) => {
    const sentinel = setup({ weights: { failedBrowserCheck: 1 } })
    for (let i = 0; i < 5; i++) {
      assert.isTrue(await login(sentinel))
    }
  })

  test('rules in block mode do not weigh: they reject the request', async ({ assert }) => {
    const sentinel = createSentinel({ fingerprint: { enabled: true, encryptionKey: KEY } })
    const ctx = createContext({ body: { email: 'jane@example.com' } })
    await run(protect(sentinel, 'login'), ctx).catch(() => {})

    assert.equal(sentinel.weight(ctx), 1)
  })

  test('a disposable email let through costs 3 signups', async ({ assert }) => {
    const sentinel = createSentinel({
      signup: { blockDisposableEmails: false, maxSignupsPerIp: 4 },
    })
    const signup = (email: string) =>
      run(protect(sentinel, 'signup'), createContext({ body: { email } }))

    assert.isTrue(await signup('bot@yopmail.com'))
    assert.isTrue(await signup('jane@gmail.com'))
    const error = await signup('john@gmail.com').catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('the match tells a missing token from a bot', async ({ assert }) => {
    const sentinel = setup()
    const missing = createContext({ body: { email: 'jane@example.com' } })
    await run(protect(sentinel, 'login'), missing)
    const automated = createContext({ body: { email: 'john@example.com' }, headers: await bot() })
    await run(protect(sentinel, 'login'), automated)

    assert.equal(missing.sentinel!.matches[0].reason, 'E_FP_TOKEN_MISSING')
    assert.equal(sentinel.weight(missing), 3)
    assert.equal(automated.sentinel!.matches[0].reason, 'E_BOT_DETECTED')
    assert.equal(sentinel.weight(automated), 5)
  })
})
