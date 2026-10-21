import { test } from '@japa/runner'
import {
  DEFAULT_FINGERPRINT_KEY,
  assertProductionReady,
  defineConfig,
} from '../src/define_config.js'

test.group('defineConfig', () => {
  test('works without any option, browser fingerprint off', ({ assert }) => {
    const config = defineConfig()

    assert.equal(config.mode, 'block')
    assert.isFalse(config.fingerprint.enabled)
    assert.isTrue(config.signup.blockDisposableEmails)
    assert.isFalse(config.signup.refreshDisposableDomains)
    assert.equal(config.login.accountField, 'email')
    assert.equal(config.login.maxAttemptsPerAccountAndIp, 5)
    assert.equal(config.login.maxAttemptsPerAccount, 50)
    assert.isTrue(config.login.rateLimit)
    assert.equal(config.signup.blockDuration, '1 hour')
    assert.deepEqual(config.weights, {
      failedBrowserCheck: 3,
      automatedBrowser: 5,
      disposableEmail: 3,
    })
  })

  test('merges partial sections with the defaults', ({ assert }) => {
    const config = defineConfig({ login: { maxAttemptsPerIp: 50 } })

    assert.equal(config.login.maxAttemptsPerIp, 50)
    assert.equal(config.login.maxAttemptsPerAccountAndIp, 5)
    assert.equal(config.login.windowDuration, '15 mins')
  })

  test('does not share sections between configs', ({ assert }) => {
    defineConfig().login.maxAttemptsPerIp = 1
    assert.equal(defineConfig().login.maxAttemptsPerIp, 10)
  })

  test('weights are integers of 1 or more', ({ assert }) => {
    assert.equal(defineConfig({ weights: { automatedBrowser: 2 } }).weights.automatedBrowser, 2)
    assert.throws(() => defineConfig({ weights: { automatedBrowser: 0 } }), /integer of 1 or more/)
    assert.throws(
      () => defineConfig({ weights: { failedBrowserCheck: 1.5 } }),
      /weights.failedBrowserCheck/
    )
  })

  test('requires a key when fingerprint is enabled', ({ assert }) => {
    assert.throws(
      () => defineConfig({ fingerprint: { enabled: true } }),
      /encryptionKey is required/
    )
  })

  test('refuses the sandbox key in production', ({ assert }) => {
    const sandbox = defineConfig({
      fingerprint: { enabled: true, encryptionKey: DEFAULT_FINGERPRINT_KEY },
    })
    assert.throws(() => assertProductionReady(sandbox), /public sandbox key/)

    const own = defineConfig({ fingerprint: { enabled: true, encryptionKey: 'my-own-key' } })
    assert.doesNotThrow(() => assertProductionReady(own))

    const disabled = defineConfig({ fingerprint: { encryptionKey: DEFAULT_FINGERPRINT_KEY } })
    assert.doesNotThrow(() => assertProductionReady(disabled))
  })
})
