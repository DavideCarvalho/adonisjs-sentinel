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
    assert.equal(config.login.maxAttemptsPerAccount, 5)
  })

  test('merges partial sections with the defaults', ({ assert }) => {
    const config = defineConfig({ login: { maxAttemptsPerIp: 50 } })

    assert.equal(config.login.maxAttemptsPerIp, 50)
    assert.equal(config.login.maxAttemptsPerAccount, 5)
    assert.equal(config.login.windowDuration, '15 mins')
  })

  test('does not share sections between configs', ({ assert }) => {
    defineConfig().login.maxAttemptsPerIp = 1
    assert.equal(defineConfig().login.maxAttemptsPerIp, 10)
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
