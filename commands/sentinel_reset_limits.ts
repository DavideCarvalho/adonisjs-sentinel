import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import type { LimiterConsumptionOptions } from '@adonisjs/limiter/types'
import type { SentinelMode } from '../src/types.js'

const MODES: SentinelMode[] = ['block', 'count']

/**
 * Unblocks an IP address or an account by deleting its Sentinel counters,
 * in both modes. Only Sentinel keys are touched: `limiter.clear()` would
 * truncate the whole table or flush the whole Redis database.
 */
export default class SentinelResetLimits extends BaseCommand {
  static commandName = 'sentinel:reset-limits'
  static description = 'Clear the Sentinel rate limit counters of an IP address or an account'

  static options: CommandOptions = {
    startApp: true,
  }

  @flags.string({ description: 'IP address to unblock (login, signup and beacon), IPv6 per /64' })
  declare ip?: string

  @flags.string({
    description: 'Account to unblock (login). With --ip, also its counter for that IP',
  })
  declare account?: string

  async run() {
    if (!this.ip && !this.account) {
      this.logger.error('Pass --ip and/or --account')
      this.exitCode = 1
      return
    }

    const sentinel = await this.app.container.make('sentinel')
    const counters: [LimiterConsumptionOptions | undefined, string][] = []
    const ip = this.ip ? sentinel.ipIdentity(this.ip) : undefined
    const account = this.account?.trim().toLowerCase()
    for (const mode of MODES) {
      if (ip) {
        counters.push([sentinel.loginLimits('ip'), sentinel.limiterKey('login', mode, 'ip', ip)])
        counters.push([sentinel.signupLimits('ip'), sentinel.limiterKey('signup', mode, 'ip', ip)])
        counters.push([sentinel.beaconLimits(), sentinel.limiterKey('beacon', mode, 'ip', ip)])
      }
      if (account) {
        counters.push([
          sentinel.loginLimits('account'),
          sentinel.limiterKey('login', mode, 'account', sentinel.keyPart(account)),
        ])
      }
      if (ip && account) {
        counters.push([
          sentinel.loginLimits('accountAndIp'),
          sentinel.limiterKey('login', mode, 'account-ip', sentinel.keyPart(account), ip),
        ])
      }
    }

    for (const [options, key] of counters) {
      // Turned off counters have no key to delete
      if (options) {
        await sentinel.limiter(options).delete(key)
      }
    }

    this.logger.success(
      `Sentinel counters cleared for ${[this.ip, this.account].filter(Boolean).join(' and ')}`
    )
  }
}
