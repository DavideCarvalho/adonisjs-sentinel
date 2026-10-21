import { test } from '@japa/runner'
import { E_BOT_DETECTED, E_TOO_MANY_ATTEMPTS } from '../src/errors.js'
import { createContext, fakeSession } from './helpers.js'

test.group('Errors', () => {
  test('JSON requests get the error and a Retry-After header', async ({ assert }) => {
    const ctx = createContext({ headers: { accept: 'application/json' } })
    const error = new E_TOO_MANY_ATTEMPTS('Too many login attempts from this IP address', 1800)
    await error.handle(error, ctx)

    assert.equal(ctx.response.getStatus(), 429)
    assert.equal(ctx.response.getHeader('retry-after'), '1800')
    assert.deepEqual(ctx.response.getBody(), {
      errors: [
        {
          code: 'E_TOO_MANY_ATTEMPTS',
          // Generic: which limit was reached stays on the server
          message: 'Too many attempts. Please try again later',
          retryAfter: 1800,
        },
      ],
    })
  })

  test('JSON:API requests get a JSON:API error', async ({ assert }) => {
    const ctx = createContext({ headers: { accept: 'application/vnd.api+json' } })
    const error = new E_BOT_DETECTED('Browser verification failed', 'E_FP_TOKEN_MISSING')
    await error.handle(error, ctx)

    assert.equal(ctx.response.getStatus(), 403)
    assert.deepEqual(ctx.response.getBody(), {
      errors: [
        {
          // Neither "bot" nor the reason: a bot would know what to fix
          code: 'E_REQUEST_BLOCKED',
          title: 'Request blocked',
          meta: {},
        },
      ],
    })
  })

  test('HTML forms get a flash message and a redirect back', async ({ assert }) => {
    const ctx = createContext({ headers: { accept: 'text/html', referer: '/login' } })
    const session = fakeSession(ctx)
    const error = new E_TOO_MANY_ATTEMPTS('Too many login attempts for this account', 60)
    await error.handle(error, ctx)

    assert.equal(ctx.response.getStatus(), 302)
    assert.equal(ctx.response.getHeader('location'), '/login')
    assert.equal(session.flashed.error, 'Too many attempts. Please try again later')
    assert.deepEqual(session.flashed.errorsBag, {
      E_TOO_MANY_ATTEMPTS: 'Too many attempts. Please try again later',
    })
  })

  test('HTML without session gets a plain text error', async ({ assert }) => {
    const ctx = createContext({ headers: { accept: 'text/html' } })
    const error = new E_BOT_DETECTED()
    await error.handle(error, ctx)

    assert.equal(ctx.response.getStatus(), 403)
    assert.equal(ctx.response.getBody(), 'Request blocked')
  })
})
