import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { Sentinel } from '../sentinel.js'

/**
 * Normalizes the account identifier from an untrusted body. Anything that
 * is not a string (number, array, object...) is ignored.
 */
function normalizeAccount(input: unknown): string | undefined {
  if (typeof input !== 'string') return undefined
  const account = input.trim().toLowerCase()
  return account.length > 0 ? account : undefined
}

/**
 * Without a custom check: a status below 400 (2xx for APIs, 3xx for
 * session forms) and no error flashed to the session. A wrong password
 * on a form is also a redirect: `E_INVALID_CREDENTIALS` flashes its
 * message (`error`, `errorsBag`) and redirects back, and so do
 * validation errors.
 */
async function isSuccessfulLogin(sentinel: Sentinel, ctx: HttpContext): Promise<boolean> {
  const custom = sentinel.config.login.isSuccessful
  if (custom) {
    return custom(ctx)
  }

  const flash = (ctx as any).session?.responseFlashMessages
  const flashedError = flash ? flash.has('error') || flash.has('errorsBag') : false
  return ctx.response.getStatus() < 400 && !flashedError
}

/**
 * Brute force and credential stuffing protection of the login route.
 *
 * A point is reserved per IP, account and device before the controller
 * runs, so attackers are rejected before any password hashing. Successful
 * logins give the points back.
 */
export async function protectLogin(sentinel: Sentinel, ctx: HttpContext, next: NextFn) {
  const config = sentinel.config.login
  const mode = sentinel.modeFor('login')
  const account = normalizeAccount(ctx.request.input(config.accountField))
  const fsid = sentinel.state(ctx).fingerprint?.fsid

  const counters = [
    {
      options: sentinel.loginLimits('ip'),
      key: sentinel.limiterKey('login', mode, 'ip', sentinel.ipIdentity(ctx.request.ip())),
      message: 'Too many login attempts from this IP address',
      details: { limit: 'ip' },
      onSuccess: 'decrement' as const,
    },
    ...(account
      ? [
          {
            options: sentinel.loginLimits('account'),
            key: sentinel.limiterKey('login', mode, 'account', account),
            message: 'Too many login attempts for this account',
            details: { limit: 'account', account },
            onSuccess: 'delete' as const,
          },
        ]
      : []),
    ...(fsid
      ? [
          {
            options: sentinel.loginLimits('device'),
            key: sentinel.limiterKey('login', mode, 'device', fsid),
            message: 'Too many login attempts from this device',
            details: { limit: 'device', fsid },
            onSuccess: 'decrement' as const,
          },
        ]
      : []),
  ]

  /**
   * 1. Reserve the points BEFORE running the controller. `consume()` is
   * an atomic increment-and-check: parallel bursts cannot slip through.
   */
  for (const counter of counters) {
    await sentinel.consume(
      ctx,
      'login',
      counter.options,
      counter.key,
      counter.message,
      counter.details
    )
  }

  /**
   * 2. Run the controller. Errors it throws are already turned into a
   * response (400, redirect back...) when next() returns.
   */
  await next()

  /**
   * 3. Successful login: refund the IP and device points, reset the
   * account counter (the owner proved their identity). Failures keep
   * the reserved points.
   */
  if (await isSuccessfulLogin(sentinel, ctx)) {
    for (const counter of counters) {
      const limiter = sentinel.limiter(counter.options)
      if (counter.onSuccess === 'delete') {
        await limiter.delete(counter.key)
      } else {
        await limiter.decrement(counter.key)
      }
    }
  }
}
