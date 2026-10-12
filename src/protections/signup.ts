import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { E_DISPOSABLE_EMAIL } from '../errors.js'
import type { Sentinel } from '../sentinel.js'

/**
 * Fake account protection of the signup route: disposable emails and
 * signups per IP.
 */
export async function protectSignup(sentinel: Sentinel, ctx: HttpContext, next: NextFn) {
  const config = sentinel.config.signup
  if (config.blockDisposableEmails) {
    const domain = sentinel.disposableEmails.domainOf(ctx.request.input(config.emailField))
    if (domain) {
      sentinel.enforce(ctx, 'signup', new E_DISPOSABLE_EMAIL(), { domain })
    }
  }

  await sentinel.consume(
    ctx,
    'signup',
    sentinel.signupLimits(),
    sentinel.limiterKey(
      'signup',
      sentinel.modeFor('signup'),
      'ip',
      sentinel.ipIdentity(ctx.request.ip())
    ),
    'Too many signups from this IP address',
    { limit: 'ip' }
  )

  return next()
}
