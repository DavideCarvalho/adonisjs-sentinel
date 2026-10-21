import { isIPv4, isIPv6 } from 'node:net'
import type { Exception } from '@adonisjs/core/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import type { Logger } from '@adonisjs/core/logger'
import type { Limiter } from '@adonisjs/limiter'
import type { LimiterConsumptionOptions } from '@adonisjs/limiter/types'
import { errors as limiterErrors } from '@adonisjs/limiter'
import { E_BOT_DETECTED, E_TOO_MANY_ATTEMPTS } from './errors.js'
import { detectBot, parseFingerprint } from './fingerprint.js'
import { DisposableEmails } from './services/disposable_emails.js'
import type {
  SentinelConfig,
  SentinelMatch,
  SentinelMode,
  SentinelRequestState,
  SentinelRule,
} from './types.js'

/**
 * `::ffff:1.2.3.4` -> `1.2.3.4` (what Node reports on dual-stack sockets).
 */
function normalizeIp(ip: string): string {
  const trimmed = ip.trim().toLowerCase()
  if (trimmed.startsWith('::ffff:') && isIPv4(trimmed.slice(7))) {
    return trimmed.slice(7)
  }
  return trimmed
}

/**
 * The 8 groups of an IPv6 address, without zone and `::` shorthand.
 */
function expandIpv6(ip: string): string[] {
  const [head, tail = ''] = ip.split('%')[0].split('::')
  const left = head ? head.split(':') : []
  const right = tail ? tail.split(':') : []

  // Embedded IPv4 (::ffff:1.2.3.4 style) takes two groups
  const last = right.at(-1) ?? left.at(-1)
  if (last?.includes('.')) {
    const [a, b, c, d] = last.split('.').map(Number)
    const groups = [((a << 8) | b).toString(16), ((c << 8) | d).toString(16)]
    if (right.length) right.splice(-1, 1, ...groups)
    else left.splice(-1, 1, ...groups)
  }

  const zeros = Array.from({ length: 8 - left.length - right.length }, () => '0')
  return [...left, ...(ip.includes('::') ? zeros : []), ...right].map((group) =>
    Number.parseInt(group, 16).toString(16)
  )
}

/**
 * The limiter manager of @adonisjs/limiter, whatever its stores.
 */
export interface LimiterManagerLike {
  use(options: LimiterConsumptionOptions): Limiter
  use(store: string, options: LimiterConsumptionOptions): Limiter
}

export type LoginCounter = 'ip' | 'accountAndIp' | 'account' | 'device'
export type SignupCounter = 'ip' | 'device'

/**
 * A rate limit counter of a protected route.
 */
export interface Counter {
  options: LimiterConsumptionOptions
  key: string
  message: string
  details: Record<string, unknown>
}

/**
 * Tolerated clock skew between the browser and the server.
 */
const CLOCK_SKEW_MS = 5000

/**
 * Shared state and checks of the Sentinel middleware. Registered as a
 * singleton by the provider.
 */
export class Sentinel {
  readonly disposableEmails: DisposableEmails

  constructor(
    readonly config: SentinelConfig,
    protected limiterManager: LimiterManagerLike,
    protected logger: Logger
  ) {
    this.disposableEmails = new DisposableEmails(logger)
  }

  /**
   * Downloads the latest disposable domains when enabled. Called by the
   * provider for the web environment only.
   */
  async start() {
    if (this.config.signup.refreshDisposableDomains) {
      await this.disposableEmails.refresh()
    }
  }

  /**
   * Mode of a rule: its own `mode`, else the global one.
   */
  modeFor(rule: SentinelRule): SentinelMode {
    return this.config[rule].mode ?? this.config.mode
  }

  /**
   * Rate limit key of a rule. Counters are kept per mode, so switching from
   * `count` to `block` starts from zero instead of blocking at once every
   * IP that was only observed.
   */
  limiterKey(rule: SentinelRule, mode: SentinelMode, ...parts: string[]): string {
    return ['sentinel', mode, rule, ...parts].join(':')
  }

  /**
   * Rate limit identity of an IP address. IPv4-mapped addresses count as
   * IPv4, and IPv6 addresses per /64: a single host usually gets a whole
   * /64, it could rotate addresses at every attempt otherwise.
   */
  ipIdentity(rawIp: string): string {
    const ip = normalizeIp(rawIp)
    if (!isIPv6(ip)) {
      return ip
    }
    return `${expandIpv6(ip).slice(0, 4).join(':')}::/64`
  }

  /**
   * Options of a login counter, undefined when it is turned off. Always use
   * the same options for a key: the memory store keeps one bucket per
   * options.
   */
  loginLimits(counter: LoginCounter): LimiterConsumptionOptions | undefined {
    const config = this.config.login
    if (!config.rateLimit && counter !== 'device') {
      return undefined
    }
    const requests = {
      ip: config.maxAttemptsPerIp,
      accountAndIp: config.maxAttemptsPerAccountAndIp,
      account: config.maxAttemptsPerAccount,
      device: config.maxAttemptsPerDevice,
    }[counter]
    if (requests === false) {
      return undefined
    }
    return { requests, duration: config.windowDuration, blockDuration: config.blockDuration }
  }

  /**
   * Options of a signup counter, undefined when it is turned off.
   */
  signupLimits(counter: SignupCounter): LimiterConsumptionOptions | undefined {
    const config = this.config.signup
    const requests = counter === 'ip' ? config.maxSignupsPerIp : config.maxSignupsPerDevice
    if (requests === false) {
      return undefined
    }
    return {
      requests,
      duration: counter === 'ip' ? config.windowDuration : config.deviceWindowDuration,
      blockDuration: config.blockDuration,
    }
  }

  /**
   * Points the request costs on the login and signup counters: the highest
   * weight of the rules that matched in `count` mode, 1 otherwise.
   */
  weight(ctx: HttpContext): number {
    const weights = this.config.weights
    let weight = 1
    for (const match of this.state(ctx).matches) {
      if (match.mode !== 'count') {
        continue
      }
      if (match.rule === 'fingerprint') {
        const automated = match.reason === 'E_BOT_DETECTED'
        weight = Math.max(weight, automated ? weights.automatedBrowser : weights.failedBrowserCheck)
      } else if (match.code === 'E_DISPOSABLE_EMAIL') {
        weight = Math.max(weight, weights.disposableEmail)
      }
    }
    return weight
  }

  /**
   * Points taken from a counter: the weight, capped at its limit so a
   * suspicious client keeps one attempt.
   */
  amount(counter: Counter, weight: number): number {
    return Math.min(weight, counter.options.requests)
  }

  /**
   * Limiter of the configured store.
   */
  limiter(options: LimiterConsumptionOptions) {
    return this.config.limiterStore
      ? this.limiterManager.use(this.config.limiterStore, options)
      : this.limiterManager.use(options)
  }

  /**
   * Request state, created on first access.
   */
  state(ctx: HttpContext): SentinelRequestState {
    ctx.sentinel ??= { matches: [], checked: false }
    return ctx.sentinel
  }

  /**
   * Applies a rule that matched. In `block` mode the error is thrown, in
   * `count` mode it is only recorded and logged, and the request goes on.
   */
  enforce(
    ctx: HttpContext,
    rule: SentinelRule,
    error: Exception,
    details?: Record<string, unknown>
  ): void {
    const mode = this.modeFor(rule)
    const match: SentinelMatch = {
      rule,
      code: error.code ?? 'E_SENTINEL',
      ...('reason' in error && typeof error.reason === 'string' ? { reason: error.reason } : {}),
      message: error.message,
      mode,
      ...(details ? { details } : {}),
    }
    this.state(ctx).matches.push(match)

    if (mode === 'block') {
      throw error
    }

    this.logger.warn(
      { ip: ctx.request.ip(), url: ctx.request.url(), ...match },
      `[Sentinel] COUNT ${rule} ${match.code} (would have blocked)`
    )
  }

  /**
   * Consumes `amount` points. When the limit is reached, enforces the rule
   * with a 429 error.
   */
  async consume(ctx: HttpContext, rule: 'login' | 'signup', counter: Counter, amount = 1) {
    try {
      await this.limiter(counter.options).consume(counter.key, amount)
    } catch (error) {
      if (!(error instanceof limiterErrors.E_TOO_MANY_REQUESTS)) {
        throw error
      }
      const retryAfter = error.response.availableIn
      this.enforce(ctx, rule, new E_TOO_MANY_ATTEMPTS(counter.message, retryAfter), {
        ...counter.details,
        retryAfter,
      })
    }
  }

  /**
   * Tells a successful attempt from a failed one once the controller ran.
   * Without a custom check: a status below 400 (2xx for APIs, 3xx for
   * session forms) and no error flashed to the session. A wrong password
   * on a form is also a redirect: `E_INVALID_CREDENTIALS` flashes its
   * message (`error`, `errorsBag`) and redirects back, and so do
   * validation errors.
   */
  async isSuccessful(
    ctx: HttpContext,
    custom?: (ctx: HttpContext) => boolean | Promise<boolean>
  ): Promise<boolean> {
    if (custom) {
      return custom(ctx)
    }
    const flash = (ctx as any).session?.responseFlashMessages
    const flashedError = flash ? flash.has('error') || flash.has('errorsBag') : false
    return ctx.response.getStatus() < 400 && !flashedError
  }

  /**
   * Checks shared by every Sentinel middleware (the browser token). Runs
   * once per request.
   */
  async check(ctx: HttpContext) {
    const state = this.state(ctx)
    if (state.checked) {
      return
    }
    state.checked = true

    await this.checkFingerprint(ctx)
  }

  /**
   * Records a token nonce. False when it was already used: the nonce is
   * kept as long as its token could pass the age check.
   */
  protected async claimNonce(mode: SentinelMode, nonce: string): Promise<boolean> {
    const options = {
      requests: 1,
      duration: Math.ceil((this.config.fingerprint.maxAgeMs + CLOCK_SKEW_MS) / 1000),
    }
    try {
      await this.limiter(options).consume(this.limiterKey('fingerprint', mode, 'nonce', nonce))
      return true
    } catch (error) {
      if (error instanceof limiterErrors.E_TOO_MANY_REQUESTS) {
        return false
      }
      throw error
    }
  }

  protected async checkFingerprint(ctx: HttpContext) {
    const config = this.config.fingerprint
    if (!config.enabled) {
      return
    }

    const token = ctx.request.header(config.headerName)
    if (!token) {
      return this.enforce(
        ctx,
        'fingerprint',
        new E_BOT_DETECTED('Browser verification failed', 'E_FP_TOKEN_MISSING')
      )
    }

    const payload = parseFingerprint(token, config.encryptionKey)
    if (!payload) {
      return this.enforce(
        ctx,
        'fingerprint',
        new E_BOT_DETECTED('Browser verification failed', 'E_FP_TOKEN_INVALID')
      )
    }

    const ageMs = Date.now() - payload.time
    if (ageMs > config.maxAgeMs || ageMs < -CLOCK_SKEW_MS) {
      return this.enforce(
        ctx,
        'fingerprint',
        new E_BOT_DETECTED('Browser verification failed', 'E_FP_TOKEN_EXPIRED'),
        { ageMs }
      )
    }

    // Anti-replay: each token is accepted once
    if (!(await this.claimNonce(this.modeFor('fingerprint'), payload.nonce))) {
      return this.enforce(
        ctx,
        'fingerprint',
        new E_BOT_DETECTED('Browser verification failed', 'E_FP_TOKEN_REPLAYED')
      )
    }

    const { fsid, detections } = detectBot(payload, ctx.request.header('user-agent'))
    const blocking = Object.entries(detections)
      .filter(
        ([rule, { detected, severity }]) =>
          detected && (severity === 'high' || (rule === 'aiAgent' && config.blockAiAgents))
      )
      .map(([rule]) => rule)
    if (blocking.length) {
      this.enforce(
        ctx,
        'fingerprint',
        new E_BOT_DETECTED('Automated browser detected', 'E_BOT_DETECTED'),
        { fsid, detections: blocking }
      )
    }

    // Also in count mode and for low / medium rules, so the app can score the request itself
    this.state(ctx).fingerprint = { ...payload, fsid, detections }
  }
}
