import type { HttpContext } from '@adonisjs/core/http'
import { E_TOO_MANY_ATTEMPTS } from '../errors.js'
import type { Sentinel } from '../sentinel.js'

/**
 * Page the beacon was sent from, as given by the client: a path, cut.
 */
function pageOf(input: unknown): string | undefined {
  if (typeof input !== 'string' || !input.startsWith('/')) {
    return undefined
  }
  return input.slice(0, 256)
}

/**
 * Beacon route: the browser client posts one token per page load, so every
 * visitor that runs JavaScript gets a verdict, not only logins and signups.
 *
 * The browser check never blocks here: one verdict line is logged and the
 * answer is a 204. Only the rate limit per IP can reject a beacon, and it
 * answers a bare 429 instead of throwing, so nothing is flashed to the
 * session of a real visitor behind a busy NAT.
 */
export async function protectBeacon(sentinel: Sentinel, ctx: HttpContext) {
  if (!sentinel.config.fingerprint.enabled) {
    return ctx.response.noContent()
  }

  // Before the token is read: a blocked flood costs no decryption and no
  // nonce write
  const options = sentinel.beaconLimits()
  if (options) {
    try {
      await sentinel.consume(ctx, 'beacon', {
        options,
        key: sentinel.limiterKey(
          'beacon',
          sentinel.modeFor('beacon'),
          'ip',
          sentinel.ipIdentity(ctx.request.ip())
        ),
        message: 'Too many beacons from this IP address',
        details: { limit: 'ip' },
      })
    } catch (error) {
      if (!(error instanceof E_TOO_MANY_ATTEMPTS)) {
        // Even the memory fallback failed: the beacon only measures, so it
        // goes on without its rate limit rather than answering a 500
        sentinel.warnStoreFailure(error)
        return ctx.response.noContent()
      }
      ctx.response.header('Retry-After', String(error.retryAfter))
      return ctx.response.status(429)
    }
  }
  // Flood let through in count mode: already logged as a match
  const flooding = sentinel.state(ctx).matches.some((match) => match.rule === 'beacon')

  // Not read either: each token read stores a nonce
  if (!flooding) {
    sentinel.state(ctx).observeOnly = true
    await sentinel.check(ctx)
    sentinel.logBeacon(ctx, pageOf(ctx.request.input('page')))
  }
  ctx.response.noContent()
}
