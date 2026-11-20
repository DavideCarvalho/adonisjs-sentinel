import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { E_DISPOSABLE_EMAIL } from '../errors.js'
import type { Counter, Sentinel } from '../sentinel.js'

/**
 * Fake account protection of the signup route: disposable emails, and
 * successful signups per IP and per device.
 */
export async function protectSignup(sentinel: Sentinel, ctx: HttpContext, next: NextFn) {
  const config = sentinel.config.signup
  const mode = sentinel.modeFor('signup')

  const domain = sentinel.disposableEmails.domainOf(ctx.request.input(config.emailField))
  if (domain && config.blockDisposableEmails) {
    sentinel.enforce(ctx, 'signup', new E_DISPOSABLE_EMAIL(), { domain })
  }

  const ipOptions = sentinel.signupLimits('ip')
  const deviceOptions = sentinel.signupLimits('device')
  const fsid = sentinel.state(ctx).fingerprint?.fsid
  const counters: Counter[] = []
  if (ipOptions) {
    counters.push({
      options: ipOptions,
      key: sentinel.limiterKey('signup', mode, 'ip', sentinel.ipIdentity(ctx.request.ip())),
      message: 'Too many signups from this IP address',
      details: { limit: 'ip' },
    })
  }
  if (deviceOptions && fsid) {
    counters.push({
      options: deviceOptions,
      key: sentinel.limiterKey('signup', mode, 'device', sentinel.keyPart(fsid)),
      message: 'Too many signups from this device',
      details: { limit: 'device', fsid },
    })
  }

  /**
   * Reserve the points before the controller, so parallel bursts cannot
   * slip through, and give them back when the signup failed: only created
   * accounts count, a typo in the form does not. A disposable email that
   * was let through costs more, unless the counters only observe.
   */
  const weight = Math.max(
    sentinel.weight(ctx, 'signup'),
    mode === 'block' && domain && !config.blockDisposableEmails
      ? sentinel.config.weights.disposableEmail
      : 1
  )
  for (const counter of counters) {
    await sentinel.consume(ctx, 'signup', counter, sentinel.amount(counter, weight))
  }

  await next()

  const success = await sentinel.isSuccessful(ctx, config.isSuccessful)
  sentinel.logAttempt(ctx, 'signup', {
    success,
    weight,
    counters,
    account: ctx.request.input(config.emailField),
  })
  if (!success) {
    for (const counter of counters) {
      await sentinel.afterResponse(() =>
        sentinel.limiter(counter.options).decrement(counter.key, sentinel.amount(counter, weight))
      )
    }
  }
}
