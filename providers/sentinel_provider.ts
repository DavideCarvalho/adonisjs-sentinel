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

  register() {
    this.app.container.singleton(Sentinel, async (resolver) => {
      const config = this.app.config.get<SentinelConfig>('sentinel', defineConfig())
      const limiter = await resolver.make('limiter.manager')
      const logger = await resolver.make('logger')
      // Secret of config/app.ts, or a plain string
      const appKey = this.app.config.get<any>('app.appKey')
      const logKey = typeof appKey?.release === 'function' ? appKey.release() : appKey
      return new Sentinel(config, limiter, logger, typeof logKey === 'string' ? logKey : undefined)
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
