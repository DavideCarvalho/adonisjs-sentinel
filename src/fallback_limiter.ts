import { errors as limiterErrors } from '@adonisjs/limiter'
import type { Limiter, LimiterResponse } from '@adonisjs/limiter'

/**
 * The limiter operations Sentinel uses.
 */
export interface SentinelLimiter {
  readonly name: string
  consume(key: string, amount?: number, options?: { dryRun?: boolean }): Promise<LimiterResponse>
  increment(key: string, amount?: number): Promise<LimiterResponse>
  decrement(key: string, amount?: number): Promise<LimiterResponse>
  delete(key: string): Promise<boolean>
  remaining(key: string): Promise<number>
}

/**
 * A limiter that falls back to a memory store when its store fails (Redis
 * or the database down, a timeout...), like the `insuranceLimiter` of
 * rate-limiter-flexible. The routes stay protected instead of answering a
 * 500, even in `block` mode, and the store is tried again on every call,
 * so Sentinel moves back to it as soon as it answers.
 *
 * During the outage the counters are kept per process: behind several
 * replicas, a client gets one budget per replica, and the counters start
 * from zero at both ends of the outage.
 *
 * A rejection (`E_TOO_MANY_REQUESTS`) is an answer of the store, not a
 * failure: it is never retried.
 */
export class FallbackLimiter implements SentinelLimiter {
  constructor(
    protected primary: Limiter,
    protected fallback: () => Limiter,
    protected onFailure: (error: unknown) => void
  ) {}

  get name() {
    return this.primary.name
  }

  protected async run<T>(operation: (limiter: Limiter) => Promise<T>): Promise<T> {
    try {
      return await operation(this.primary)
    } catch (error) {
      if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
        throw error
      }
      this.onFailure(error)
      return operation(this.fallback())
    }
  }

  consume(key: string, amount?: number, options?: { dryRun?: boolean }) {
    return this.run((limiter) => limiter.consume(key, amount, options))
  }

  increment(key: string, amount?: number) {
    return this.run((limiter) => limiter.increment(key, amount))
  }

  decrement(key: string, amount?: number) {
    return this.run((limiter) => limiter.decrement(key, amount))
  }

  delete(key: string) {
    return this.run((limiter) => limiter.delete(key))
  }

  remaining(key: string) {
    return this.run((limiter) => limiter.remaining(key))
  }
}
