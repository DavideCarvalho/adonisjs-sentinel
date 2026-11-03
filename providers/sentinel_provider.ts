import type { ApplicationService } from '@adonisjs/core/types'
import { assertProductionReady, defineConfig } from '../src/define_config.js'
import { Sentinel } from '../src/sentinel.js'
import type { SentinelConfig } from '../src/types.js'

declare module '@adonisjs/core/types' {
  interface ContainerBindings {
    sentinel: Sentinel
  }
}

export default class SentinelProvider {
  #sentinel?: Sentinel

  constructor(protected app: ApplicationService) {}

  /**
   * Key of the account hash of the logs: `logging.hashKey`, else the
   * `appKey` of config/app.ts (v6), else the `APP_KEY` env variable (v7,
   * where the key moved to config/encryption.ts). Secrets are released.
   */
  protected logKey(config: SentinelConfig): string | undefined {
    const candidates: unknown[] = [
      config.logging.hashKey,
      this.app.config.get<unknown>('app.appKey', undefined),
      process.env.APP_KEY,
    ]
    for (const candidate of candidates) {
      const value =
        typeof (candidate as any)?.release === 'function'
          ? (candidate as { release(): unknown }).release()
          : candidate
      if (typeof value === 'string' && value.length > 0) {
        return value
      }
    }
    return undefined
  }

  register() {
    this.app.container.singleton(Sentinel, async (resolver) => {
      const config = this.app.config.get<SentinelConfig>('sentinel', defineConfig())
      const limiter = await resolver.make('limiter.manager')
      const logger = await resolver.make('logger')
      const logKey = this.logKey(config)
      if (!logKey && config.logging.enabled && config.logging.account === 'hash') {
        logger.warn(
          '[Sentinel] no key to hash the accounts of the logs (logging.hashKey, app.appKey or APP_KEY): they are hashed with a plain SHA-256, which a list of emails can reverse'
        )
      }
      return new Sentinel(config, limiter, logger, logKey)
    })
    this.app.container.alias('sentinel', Sentinel)
  }

  async boot() {
    const sentinel = await this.app.container.make(Sentinel)
    this.#sentinel = sentinel
    if (this.app.inProduction) {
      assertProductionReady(sentinel.config)
    }

    try {
      const { registerVineRule } = await import('../src/vine.js')
      registerVineRule(sentinel.disposableEmails)
    } catch (error) {
      // @vinejs/vine is an optional peer dependency
      if ((error as NodeJS.ErrnoException).code !== 'ERR_MODULE_NOT_FOUND') {
        throw error
      }
    }
  }

  /**
   * The disposable domains refresh (opt-in) only runs for the HTTP server,
   * not for ace commands or tests, and the boot does not wait for it.
   */
  async start() {
    if (this.app.getEnvironment() === 'web') {
      void this.#sentinel?.start()
    }
  }
}
