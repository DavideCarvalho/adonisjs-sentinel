import { test } from '@japa/runner'
import type { GetMiddlewareArgs } from '@adonisjs/core/types/http'
import SentinelMiddleware from '../src/middleware/sentinel_middleware.js'
import { E_BOT_DETECTED, E_DISPOSABLE_EMAIL } from '../src/errors.js'
import { KEY, createContext, createSentinel, protect, run } from './helpers.js'

/**
 * Arguments of `middleware.sentinel(...)`, as AdonisJS types them.
 * Checked by `npm run typecheck`.
 */
type Args = GetMiddlewareArgs<typeof SentinelMiddleware>

export const typeChecks: Args[] = [
  [],
  ['login'],
  ['signup'],
  // @ts-expect-error unknown route
  ['logn'],
  // @ts-expect-error a single argument
  ['login', 'signup'],
]

test.group('middleware.sentinel()', () => {
  test('without argument, only runs the shared checks', async ({ assert }) => {
    const sentinel = createSentinel()
    const middleware = new SentinelMiddleware(sentinel)
    const ctx = createContext({ body: { email: 'hacker@yopmail.com' } })

    assert.isTrue(
      await run({ handle: (c, next) => middleware.handle(c, next) }, ctx),
      'disposable emails are only checked on signup'
    )
    assert.isTrue(ctx.sentinel!.checked)
  })

  test('dispatches to the route protection', async ({ assert }) => {
    const middleware = new SentinelMiddleware(createSentinel())
    const ctx = createContext({ body: { email: 'hacker@yopmail.com' } })

    const error = await middleware.handle(ctx, async () => {}, 'signup').catch((e) => e)
    assert.instanceOf(error, E_DISPOSABLE_EMAIL)
  })

  test('refuses an unknown route from untyped code', async ({ assert }) => {
    const middleware = new SentinelMiddleware(createSentinel())

    await assert.rejects(
      () => middleware.handle(createContext(), async () => {}, 'logn' as any),
      /Unknown Sentinel route "logn"/
    )
  })
})

test.group('skip hook', () => {
  const monitoring = (ctx: any) => ctx.request.header('x-monitoring') === 'secret'

  test('a skipped request reaches the controller with no check nor counter', async ({ assert }) => {
    const sentinel = createSentinel({
      skip: monitoring,
      login: { maxAttemptsPerIp: 1 },
      fingerprint: { enabled: true, encryptionKey: KEY },
    })

    // No browser token and many failures: would be blocked without the hook
    for (let i = 0; i < 3; i++) {
      const ctx = createContext({
        headers: { 'x-monitoring': 'secret' },
        body: { email: 'probe@example.com', password: 'x' },
      })
      assert.isTrue(await run(protect(sentinel, 'login'), ctx, (c) => c.response.status(400)))
      assert.isTrue(ctx.sentinel!.skipped)
      assert.lengthOf(ctx.sentinel!.matches, 0)
    }

    // The counter of the IP was not touched
    const options = sentinel.loginLimits('ip')!
    const key = sentinel.limiterKey('login', 'block', 'ip', sentinel.ipIdentity('203.0.113.7'))
    assert.equal(await sentinel.limiter(options).remaining(key), 1)

    // The token check still applies to others
    const other = createContext({ body: { email: 'jane@example.com', password: 'x' } })
    const error = await run(protect(sentinel, 'login'), other).catch((e) => e)
    assert.instanceOf(error, E_BOT_DETECTED)
  })

  test('other requests are protected as before', async ({ assert }) => {
    const sentinel = createSentinel({ skip: monitoring })
    const ctx = createContext({
      headers: { 'x-monitoring': 'wrong' },
      body: { email: 'hacker@yopmail.com' },
    })

    const error = await run(protect(sentinel, 'signup'), ctx).catch((e) => e)
    assert.instanceOf(error, E_DISPOSABLE_EMAIL)
    assert.isFalse(ctx.sentinel!.skipped)
  })

  test('is asked once per request, may be async', async ({ assert }) => {
    let calls = 0
    const sentinel = createSentinel({
      skip: async () => {
        calls++
        return true
      },
    })
    const ctx = createContext({ body: { email: 'hacker@yopmail.com' } })

    assert.isTrue(await run(protect(sentinel), ctx))
    assert.isTrue(await run(protect(sentinel, 'signup'), ctx))
    assert.equal(calls, 1)
  })

  test('a skipped beacon only answers 204', async ({ assert }) => {
    const sentinel = createSentinel({
      skip: () => true,
      fingerprint: { enabled: true, encryptionKey: KEY },
    })
    const ctx = createContext()

    assert.isFalse(await run(protect(sentinel, 'beacon'), ctx))
    assert.equal(ctx.response.getStatus(), 204)
    assert.lengthOf(ctx.sentinel!.matches, 0)
  })

  test('an error of the hook is not swallowed', async ({ assert }) => {
    const sentinel = createSentinel({
      skip: () => {
        throw new Error('database down')
      },
    })

    await assert.rejects(() => run(protect(sentinel, 'login'), createContext()), /database down/)
  })
})
