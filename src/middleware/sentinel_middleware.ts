import { inject } from '@adonisjs/core'
import { RuntimeException } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import { protectLogin } from '../protections/login.js'
import { protectSignup } from '../protections/signup.js'
// Value import: the container reads the constructor types to inject Sentinel
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { Sentinel } from '../sentinel.js'
import type { SentinelRoute } from '../types.js'

const ROUTES: SentinelRoute[] = ['login', 'signup']

/**
 * The Sentinel middleware.
 *
 * - `middleware.sentinel('login')`: brute force and credential stuffing
 * - `middleware.sentinel('signup')`: disposable emails and fake accounts
 * - `middleware.sentinel()`: browser token only, for any sensitive route
 */
@inject()
export default class SentinelMiddleware {
  constructor(protected sentinel: Sentinel) {}

  /**
   * `route` is type checked by AdonisJS from this signature:
   * `middleware.sentinel('logn')` does not compile.
   */
  async handle(ctx: HttpContext, next: NextFn, route?: SentinelRoute) {
    if (route !== undefined && !ROUTES.includes(route)) {
      throw new RuntimeException(
        `Unknown Sentinel route "${route}". Use middleware.sentinel('login'), middleware.sentinel('signup') or middleware.sentinel()`
      )
    }

    await this.sentinel.check(ctx)

    if (route === 'login') {
      return protectLogin(this.sentinel, ctx, next)
    }
    if (route === 'signup') {
      return protectSignup(this.sentinel, ctx, next)
    }
    return next()
  }
}
