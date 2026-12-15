import { test } from '@japa/runner'
import { E_TOO_MANY_ATTEMPTS } from '../src/errors.js'
import type { Sentinel } from '../src/sentinel.js'
import type { SentinelConfigInput } from '../src/types.js'
import {
  KEY,
  createContext,
  createSentinel,
  fakeSession,
  fingerprintToken,
  run,
  protect,
} from './helpers.js'

function login(
  sentinel: Sentinel,
  options: { ip?: string; email?: unknown; status?: number; headers?: Record<string, string> } = {}
) {
  const ctx = createContext({
    ip: options.ip,
    body: { email: options.email ?? 'jane@example.com', password: 'x' },
    headers: options.headers,
  })
  return {
    ctx,
    run: () =>
      run(protect(sentinel, 'login'), ctx, (c) => c.response.status(options.status ?? 400)),
  }
}

async function fail(sentinel: Sentinel, times: number, options: Parameters<typeof login>[1] = {}) {
  for (let i = 0; i < times; i++) {
    await login(sentinel, { status: 400, ...options })
      .run()
      .catch((error) => {
        if (!(error instanceof E_TOO_MANY_ATTEMPTS)) throw error
      })
  }
}

function setup(config: SentinelConfigInput = {}) {
  return createSentinel({
    login: { maxAttemptsPerIp: 10, maxAttemptsPerAccountAndIp: 5 },
    ...config,
  })
}

test.group('Login', () => {
  test('blocks an IP after 10 failed logins, before the controller', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 10; i++) {
      await login(sentinel, { email: `user${i}@example.com` }).run()
    }

    const { ctx, run: next } = login(sentinel, { email: 'other@example.com' })
    const error = await next().catch((e) => e)

    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.equal(error.status, 429)
    assert.isAbove(error.retryAfter, 0)
    assert.deepInclude(ctx.sentinel!.matches[0], { rule: 'login', mode: 'block' })
    assert.deepInclude(ctx.sentinel!.matches[0].details!, { limit: 'ip' })
  })

  test('blocks an account after 5 failed logins from the same IP', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerIp: 100 } })
    await fail(sentinel, 5)

    const { ctx, run: next } = login(sentinel, { email: ' JANE@example.com ' })
    const error = await next().catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.equal(error.message, 'Too many login attempts for this account')
    assert.deepInclude(ctx.sentinel!.matches[0].details!, { limit: 'accountAndIp' })
  })

  test('attempts refused on an account do not use up the budget of the IP', async ({ assert }) => {
    const sentinel = setup()
    // A phone retrying an old password: 5 real failures, then refused
    await fail(sentinel, 30)

    const { ctx, run: refused } = login(sentinel, { status: 200 })
    assert.instanceOf(await refused().catch((e) => e), E_TOO_MANY_ATTEMPTS)
    assert.deepInclude(ctx.sentinel!.matches[0].details!, { limit: 'accountAndIp' })

    // A colleague behind the same IP. The 5 real failures still count
    for (let i = 0; i < 5; i++) {
      assert.isTrue(await login(sentinel, { email: `user${i}@example.com` }).run())
    }
    const { ctx: last, run: next } = login(sentinel, { email: 'bob@example.com' })
    assert.instanceOf(await next().catch((e) => e), E_TOO_MANY_ATTEMPTS)
    assert.deepInclude(last.sentinel!.matches[0].details!, { limit: 'ip' })
  })

  test('a third party cannot lock the owner out from another IP', async ({ assert }) => {
    const sentinel = setup()
    await fail(sentinel, 8, { ip: '198.51.100.66' })

    assert.isTrue(await login(sentinel, { ip: '192.0.2.10', status: 200 }).run())
  })

  test('by default, an attack spread over many IPs does not lock the owner out', async ({
    assert,
  }) => {
    const sentinel = setup()
    for (let i = 0; i < 60; i++) {
      await login(sentinel, { ip: `198.51.100.${i}` }).run()
    }

    assert.isTrue(await login(sentinel, { ip: '192.0.2.10', status: 200 }).run())
  })

  test('blocks an account attacked from many IPs at the overall limit', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerAccount: 6 } })
    for (let i = 0; i < 6; i++) {
      await login(sentinel, { ip: `198.51.100.${i}` }).run()
    }

    const { ctx, run: next } = login(sentinel, { ip: '198.51.100.99' })
    const error = await next().catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.deepInclude(ctx.sentinel!.matches[0].details!, { limit: 'account' })
  })

  test('a success of the owner does not wipe a distributed attack', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerAccount: 6 } })
    for (let i = 0; i < 5; i++) {
      await login(sentinel, { ip: `198.51.100.${i}` }).run()
    }
    await login(sentinel, { ip: '192.0.2.10', status: 200 }).run()
    await login(sentinel, { ip: '198.51.100.50' }).run()

    const error = await login(sentinel, { ip: '198.51.100.51' })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('false turns a counter off', async ({ assert }) => {
    const sentinel = setup({
      login: { maxAttemptsPerIp: false, maxAttemptsPerAccountAndIp: false },
    })
    await fail(sentinel, 12)

    assert.isTrue(await login(sentinel).run())
  })

  test('rateLimit: false keeps only the device counter', async ({ assert }) => {
    const sentinel = setup({
      login: { rateLimit: false, maxAttemptsPerDevice: 2 },
      // Requests without a token go through, with no IP or account counter
      fingerprint: { enabled: true, encryptionKey: KEY, mode: 'count' },
    })
    for (let i = 0; i < 60; i++) {
      await login(sentinel).run()
    }

    for (let i = 0; i < 2; i++) {
      await login(sentinel, { headers: { 'x-fp-token': await fingerprintToken() } }).run()
    }
    const error = await login(sentinel, { headers: { 'x-fp-token': await fingerprintToken() } })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.equal(error.message, 'Too many login attempts from this device')
  })

  test('successful API logins give the points back', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 20; i++) {
      assert.isTrue(await login(sentinel, { status: 200 }).run())
    }
  })

  test('a success resets the account counter', async ({ assert }) => {
    const sentinel = setup()
    await fail(sentinel, 4)
    await login(sentinel, { status: 200 }).run()
    await fail(sentinel, 4)

    assert.isTrue(await login(sentinel, { status: 200 }).run())
  })

  test('session forms: a redirect without flashed error is a success', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 8; i++) {
      const { ctx, run: next } = login(sentinel, { status: 302 })
      fakeSession(ctx)
      assert.isTrue(await next())
    }
  })

  test('session forms: a redirect back with a flashed error is a failure', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 5; i++) {
      const { ctx, run: next } = login(sentinel, { status: 302 })
      fakeSession(ctx, { errorsBag: { E_INVALID_CREDENTIALS: 'Invalid user credentials' } })
      await next()
    }

    const error = await login(sentinel, { status: 302 })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('login.isSuccessful overrides the default check', async ({ assert }) => {
    const sentinel = setup({
      login: { isSuccessful: (ctx) => ctx.response.getHeader('location') === '/dashboard' },
    })
    for (let i = 0; i < 5; i++) {
      await run(
        protect(sentinel, 'login'),
        createContext({ body: { email: 'jane@example.com' } }),
        (ctx) => ctx.response.redirect('/login')
      )
    }

    const error = await login(sentinel, { status: 302 })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('ignores an email that is not a string', async ({ assert }) => {
    const sentinel = setup()
    for (let i = 0; i < 6; i++) {
      assert.isTrue(await login(sentinel, { email: { $ne: null } }).run())
    }
  })

  test('count mode lets the request through and records the match', async ({ assert }) => {
    const sentinel = setup({ mode: 'count' })
    await fail(sentinel, 5)

    const { ctx, run: next } = login(sentinel)
    assert.isTrue(await next())
    assert.deepInclude(ctx.sentinel!.matches[0], {
      rule: 'login',
      code: 'E_TOO_MANY_ATTEMPTS',
      mode: 'count',
    })
  })

  test('counters of count mode do not block once switched to block', async ({ assert }) => {
    const sentinel = setup({ mode: 'count' })
    await fail(sentinel, 6)

    ;(sentinel.config as any).mode = 'block'
    assert.isTrue(await login(sentinel).run())
  })

  test('emits limit:exceeded of @adonisjs/limiter, flagged dryRun in count mode', async ({
    assert,
  }) => {
    for (const mode of ['block', 'count'] as const) {
      const events: any[] = []
      const emitter = { emit: (name: string, data: unknown) => events.push({ name, data }) }
      const sentinel = createSentinel(
        { mode, login: { maxAttemptsPerIp: 10, maxAttemptsPerAccountAndIp: 5 } },
        undefined,
        emitter
      )
      await fail(sentinel, 5)
      assert.lengthOf(events, 0, mode)

      await fail(sentinel, 1)
      assert.lengthOf(events, 1, mode)
      assert.equal(events[0].name, 'limit:exceeded')
      assert.equal(events[0].data.dryRun, mode === 'count')
      assert.match(events[0].data.key, new RegExp(`^sentinel:${mode}:login:`))
    }
  })

  test('limits failed logins per device when fingerprint is enabled', async ({ assert }) => {
    const sentinel = setup({
      login: { maxAttemptsPerDevice: 3 },
      fingerprint: { enabled: true, encryptionKey: KEY },
    })
    // Same browser behind rotating IPs and accounts: same fsid
    const headers = async () => ({ 'x-fp-token': await fingerprintToken() })
    for (let i = 0; i < 3; i++) {
      await login(sentinel, {
        ip: `192.0.2.${i}`,
        email: `u${i}@example.com`,
        headers: await headers(),
      }).run()
    }

    const error = await login(sentinel, {
      ip: '192.0.2.50',
      email: 'u9@example.com',
      headers: await headers(),
    })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
    assert.equal(error.message, 'Too many login attempts from this device')
  })

  test('keys the account by its SHA-256, whatever its length', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerAccount: 2 } })
    const email = `${'a'.repeat(900_000)}@example.com`
    const attempt = (ip: string) => login(sentinel, { ip, email }).run()
    await attempt('192.0.2.1')
    await attempt('192.0.2.2')

    const key = sentinel.limiterKey('login', 'block', 'account', sentinel.keyPart(email))
    assert.isBelow(key.length, 100)
    assert.equal(await sentinel.limiter(sentinel.loginLimits('account')!).remaining(key), 0)
    assert.instanceOf(await attempt('192.0.2.3').catch((e) => e), E_TOO_MANY_ATTEMPTS)
  })

  test('reads the account from a custom field', async ({ assert }) => {
    const sentinel = setup({ login: { accountField: 'username', maxAttemptsPerAccount: 2 } })
    const attempt = (ip: string) =>
      run(protect(sentinel, 'login'), createContext({ ip, body: { username: 'Jane' } }), (ctx) =>
        ctx.response.status(400)
      )
    await attempt('192.0.2.1')
    await attempt('192.0.2.2')

    const error = await attempt('192.0.2.3').catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })
})

test.group('Login | IP identity', () => {
  test('counts an IPv4-mapped address and its IPv4 together', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerIp: 4 } })
    for (let i = 0; i < 2; i++) {
      await login(sentinel, { ip: '198.51.100.7', email: `a${i}@example.com` }).run()
      await login(sentinel, { ip: '::ffff:198.51.100.7', email: `b${i}@example.com` }).run()
    }

    const error = await login(sentinel, { ip: '198.51.100.7', email: 'c@example.com' })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)
  })

  test('counts IPv6 addresses per /64', async ({ assert }) => {
    const sentinel = setup({ login: { maxAttemptsPerIp: 3 } })
    for (const [i, ip] of [
      '2001:db8:1:2::1',
      '2001:db8:1:2:aaaa::9',
      '2001:0db8:0001:0002:ffff:ffff:ffff:ffff',
    ].entries()) {
      await login(sentinel, { ip, email: `u${i}@example.com` }).run()
    }

    const error = await login(sentinel, { ip: '2001:db8:1:2::1234', email: 'v@example.com' })
      .run()
      .catch((e) => e)
    assert.instanceOf(error, E_TOO_MANY_ATTEMPTS)

    assert.isTrue(await login(sentinel, { ip: '2001:db8:1:3::1', email: 'w@example.com' }).run())
  })

  test('ipIdentity', ({ assert }) => {
    const sentinel = setup()
    assert.equal(sentinel.ipIdentity('203.0.113.7'), '203.0.113.7')
    assert.equal(sentinel.ipIdentity('::ffff:203.0.113.7'), '203.0.113.7')
    assert.equal(sentinel.ipIdentity('::1'), '0:0:0:0::/64')
    assert.equal(sentinel.ipIdentity('2001:DB8::1'), '2001:db8:0:0::/64')
    assert.equal(sentinel.ipIdentity('fe80::1%eth0'), 'fe80:0:0:0::/64')
    assert.equal(sentinel.ipIdentity('64:ff9b::203.0.113.7'), '64:ff9b:0:0::/64')
  })
})
