import { test } from '@japa/runner'
import { IgnitorFactory } from '@adonisjs/core/factories'
import { defineConfig as defineLimiterConfig, stores } from '@adonisjs/limiter'
import SentinelResetLimits from '../commands/sentinel_reset_limits.js'
import { DEFAULT_FINGERPRINT_KEY, defineConfig } from '../src/define_config.js'
import { Sentinel } from '../src/sentinel.js'
import type { SentinelConfigInput } from '../src/types.js'

async function createApp(baseUrl: URL, sentinelConfig?: SentinelConfigInput) {
  const ignitor = new IgnitorFactory()
    .merge({
      rcFileContents: {
        providers: [
          () => import('@adonisjs/limiter/limiter_provider'),
          () => import('../providers/sentinel_provider.js'),
        ],
      },
      config: {
        limiter: defineLimiterConfig({
          default: 'memory',
          stores: { memory: stores.memory({}) },
        }),
        ...(sentinelConfig ? { sentinel: defineConfig(sentinelConfig) } : {}),
      },
    })
    .withCoreConfig()
    .withCoreProviders()
    .create(baseUrl)

  const app = ignitor.createApp('web')
  await app.init()
  await app.boot()
  return app
}

test.group('Provider', () => {
  test('registers Sentinel, with the defaults when config/sentinel.ts is missing', async ({
    assert,
    fs,
  }) => {
    const app = await createApp(fs.baseUrl)
    const sentinel = await app.container.make('sentinel')

    assert.instanceOf(sentinel, Sentinel)
    assert.strictEqual(sentinel, await app.container.make(Sentinel))
    assert.equal(sentinel.config.login.maxAttemptsPerAccountAndIp, 5)
  })

  test('the app does not boot with the sandbox key in production', async ({
    assert,
    fs,
    cleanup,
  }) => {
    const nodeEnv = process.env.NODE_ENV
    process.env.NODE_ENV = 'production'
    cleanup(() => {
      process.env.NODE_ENV = nodeEnv
    })

    await assert.rejects(
      () =>
        createApp(fs.baseUrl, {
          fingerprint: { enabled: true, encryptionKey: DEFAULT_FINGERPRINT_KEY },
        }),
      /public sandbox key/
    )
  })

  test('sentinel:reset-limits unblocks an IP without touching other keys', async ({
    assert,
    fs,
  }) => {
    const app = await createApp(fs.baseUrl)
    const sentinel = await app.container.make('sentinel')
    const limiter = sentinel.limiter(sentinel.loginLimits('ip')!)

    const blocked = sentinel.limiterKey('login', 'block', 'ip', '203.0.113.7')
    const observed = sentinel.limiterKey('login', 'count', 'ip', '203.0.113.7')
    const ipv6 = sentinel.limiterKey('login', 'block', 'ip', sentinel.ipIdentity('2001:db8::1'))
    await limiter.consume(blocked)
    await limiter.consume(observed)
    await limiter.consume(ipv6)
    await limiter.consume('app:other-limit')

    const ace = await app.container.make('ace')
    ace.ui.switchMode('raw')
    const command = await ace.create(SentinelResetLimits, ['--ip', '::ffff:203.0.113.7'])
    await command.exec()
    command.assertSucceeded()

    assert.equal(await limiter.remaining(blocked), 10)
    assert.equal(await limiter.remaining(observed), 10)
    assert.equal(await limiter.remaining('app:other-limit'), 9)

    const v6 = await ace.create(SentinelResetLimits, ['--ip', '2001:db8::ffff'])
    await v6.exec()
    assert.equal(await limiter.remaining(ipv6), 10)
  })

  test('sentinel:reset-limits --account --ip also clears the account counter of that IP', async ({
    assert,
    fs,
  }) => {
    const app = await createApp(fs.baseUrl)
    const sentinel = await app.container.make('sentinel')
    const perIp = sentinel.limiter(sentinel.loginLimits('accountAndIp')!)
    const overall = sentinel.limiter(sentinel.loginLimits('account')!)
    const ipKey = sentinel.limiterKey(
      'login',
      'block',
      'account-ip',
      'jane@example.com',
      '203.0.113.7'
    )
    const accountKey = sentinel.limiterKey('login', 'block', 'account', 'jane@example.com')
    await perIp.consume(ipKey)
    await overall.consume(accountKey)

    const ace = await app.container.make('ace')
    ace.ui.switchMode('raw')
    const command = await ace.create(SentinelResetLimits, [
      '--account',
      ' Jane@example.com ',
      '--ip',
      '203.0.113.7',
    ])
    await command.exec()
    command.assertSucceeded()

    assert.equal(await perIp.remaining(ipKey), 5)
    assert.equal(await overall.remaining(accountKey), 50)
  })

  test('sentinel:reset-limits requires an IP or an account', async ({ fs }) => {
    const app = await createApp(fs.baseUrl)
    const ace = await app.container.make('ace')
    ace.ui.switchMode('raw')

    const command = await ace.create(SentinelResetLimits, [])
    await command.exec()
    command.assertFailed()
  })
})
