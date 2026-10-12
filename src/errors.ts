import { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'

/**
 * Base of the Sentinel errors. Answers like the errors of @adonisjs/auth:
 * JSON for API requests, flash message and redirect back for HTML forms.
 */
abstract class SentinelException extends Exception {
  /**
   * Translation key, used when @adonisjs/i18n is installed.
   */
  abstract identifier: string

  protected getResponseMessage(error: this, ctx: HttpContext) {
    if ('i18n' in ctx) {
      return (ctx.i18n as any).t(error.identifier, {}, error.message) as string
    }
    return error.message
  }

  /**
   * Extra fields of the JSON error.
   */
  protected meta(): Record<string, unknown> {
    return {}
  }

  async handle(error: this, ctx: HttpContext) {
    const message = this.getResponseMessage(error, ctx)

    switch (ctx.request.accepts(['html', 'application/vnd.api+json', 'json'])) {
      case 'html':
      case null: {
        const session = (ctx as any).session
        if (session) {
          session.flashExcept(['_csrf', '_method', 'password', 'password_confirmation'])
          session.flash('error', message)
          session.flashErrors({ [error.code!]: message })
          ctx.response.redirect('back', true)
        } else {
          ctx.response.status(error.status).send(message)
        }
        break
      }
      case 'json':
        ctx.response
          .status(error.status)
          .send({ errors: [{ code: error.code, message, ...this.meta() }] })
        break
      case 'application/vnd.api+json':
        ctx.response
          .status(error.status)
          .send({ errors: [{ code: error.code, title: message, meta: this.meta() }] })
        break
    }
  }
}

/**
 * Login or signup rate limit reached. Sets the `Retry-After` header.
 */
export class TooManyAttemptsException extends SentinelException {
  static status = 429
  static code = 'E_TOO_MANY_ATTEMPTS'
  identifier = 'errors.E_TOO_MANY_ATTEMPTS'

  constructor(
    message: string,
    /** Seconds before a new attempt is allowed. */
    public retryAfter: number
  ) {
    super(message)
  }

  protected meta() {
    return { retryAfter: this.retryAfter }
  }

  async handle(error: this, ctx: HttpContext) {
    ctx.response.header('Retry-After', String(error.retryAfter))
    return super.handle(error, ctx)
  }
}

/**
 * Signup with a disposable email address.
 */
export class DisposableEmailException extends SentinelException {
  static status = 422
  static code = 'E_DISPOSABLE_EMAIL'
  identifier = 'errors.E_DISPOSABLE_EMAIL'

  constructor(message = 'Disposable email addresses are not allowed') {
    super(message)
  }
}

/**
 * Missing, invalid, expired or replayed browser token, or automated browser.
 */
export class BotDetectedException extends SentinelException {
  static status = 403
  static code = 'E_BOT_DETECTED'
  identifier = 'errors.E_BOT_DETECTED'

  constructor(
    message = 'Browser verification failed',
    /** E_FP_TOKEN_MISSING, E_FP_TOKEN_INVALID, E_FP_TOKEN_EXPIRED, E_FP_TOKEN_REPLAYED or E_BOT_DETECTED. */
    public reason = 'E_BOT_DETECTED'
  ) {
    super(message)
  }

  protected meta() {
    return { reason: this.reason }
  }
}

export const E_TOO_MANY_ATTEMPTS = TooManyAttemptsException
export const E_DISPOSABLE_EMAIL = DisposableEmailException
export const E_BOT_DETECTED = BotDetectedException

export const errors = {
  E_TOO_MANY_ATTEMPTS,
  E_DISPOSABLE_EMAIL,
  E_BOT_DETECTED,
}
