import app from '@adonisjs/core/services/app'
import type { Sentinel } from '../src/sentinel.js'

let sentinel: Sentinel

/**
 * Returns a singleton instance of Sentinel from the container
 */
await app.booted(async () => {
  sentinel = await app.container.make('sentinel')
})

export { sentinel as default }
