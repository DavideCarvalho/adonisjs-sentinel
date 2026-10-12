import { test } from '@japa/runner'
import { E_DISPOSABLE_EMAIL, E_TOO_MANY_ATTEMPTS } from '../src/errors.js'
import type { Sentinel } from '../src/sentinel.js'
import { createContext, createSentinel, run, protect } from './helpers.js'

function signup(sentinel: Sentinel, email: unknown, ip?: string) {
  const ctx = createContext({ ip, body: { email } })
  return { ctx, run: () => run(protect(sentinel, 'signup'), ctx) }
}

test.group('Signup', () => {
  test('rejects disposable emails with a 422', async ({ assert }) => {
    const sentinel = createSentinel()
    const { ctx, run: next } = signup(sentinel, 'hacker@yopmail.com')

    const error = await next().catch((e) => e)
    assert.instanceOf(error, E_DISPOSABLE_EMAIL)
    assert.equal(error.status, 422)
    assert.deepInclude(ctx.sentinel!.matches[0], { rule: 'signup', code: 'E_DISPOSABLE_EMAIL' })
    assert.deepEqual(ctx.sentinel!.matches[0].details, { domain: 'yopmail.com' })
  })

  test('lets regular emails through', async ({ assert }) => {
    const sentinel = createSentinel()
    assert.isTrue(await signup(sentinel, 'jane@gmail.com').run())
  })

  test('the disposable check can be turned off', async ({ assert }) => {
    const sentinel = createSentinel({ signup: { blockDisposableEmails: false } })
    assert.isTrue(await signup(sentinel, 'hacker@yopmail.com').run())
  })

  test('limits signups per IP', async ({ assert }) => {
    const sentinel = createSentinel({ signup: { maxSignupsPerIp: 3 } })
    for (let i = 0; i < 3; i++) {
      assert.isTrue(await signup(sentinel, `user${i}@gmail.com`).run())
    }

    const error = await signup(sentinel, 'user4@gmail.com')
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.isTrue(await signup(sentinel, 'user4@gmail.com', '198.51.100.1').run())
  })

  test('count mode records the disposable email and goes on', async ({ assert }) => {
    const sentinel = createSentinel({ signup: { mode: 'count' } })
    const { ctx, run: next } = signup(sentinel, 'hacker@yopmail.com')

    assert.isTrue(await next())
    assert.equal(ctx.sentinel!.matches[0].mode, 'count')
  })

  test('reads the email from a custom field', async ({ assert }) => {
    const sentinel = createSentinel({ signup: { emailField: 'contact' } })
    const ctx = createContext({ body: { contact: 'hacker@yopmail.com' } })

    const error = await run(protect(sentinel, 'signup'), ctx).catch((e) => e)
    assert.instanceOf(error, E_DISPOSABLE_EMAIL)
  })
})
