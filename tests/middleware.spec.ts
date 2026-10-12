import { test } from '@japa/runner'
import type { GetMiddlewareArgs } from '@adonisjs/core/types/http'
import SentinelMiddleware from '../src/middleware/sentinel_middleware.js'
import { E_DISPOSABLE_EMAIL } from '../src/errors.js'
import { createContext, createSentinel, run } from './helpers.js'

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
