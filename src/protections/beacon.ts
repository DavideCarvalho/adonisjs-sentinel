import type { HttpContext } from '@adonisjs/core/http'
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
 * Nothing is ever enforced (an error would be flashed to the session of a
 * real visitor): one verdict line is logged and the answer is a 204.
 */
export async function protectBeacon(sentinel: Sentinel, ctx: HttpContext) {
  const state = sentinel.state(ctx)
  state.observeOnly = true
  await sentinel.check(ctx)

  if (sentinel.config.fingerprint.enabled) {
    sentinel.logBeacon(ctx, pageOf(ctx.request.input('page')))
  }
  ctx.response.noContent()
}
