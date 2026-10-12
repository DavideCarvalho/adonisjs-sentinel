import { test } from '@japa/runner'
import { LoggerFactory } from '@adonisjs/core/factories/logger'
import { DisposableEmails } from '../src/services/disposable_emails.js'

function createList() {
  return new DisposableEmails(new LoggerFactory().merge({ enabled: false }).create())
}

function offline(cleanup: (fn: () => void) => void) {
  const originalFetch = globalThis.fetch
  globalThis.fetch = () => Promise.reject(new Error('network disabled'))
  cleanup(() => {
    globalThis.fetch = originalFetch
  })
}

test.group('Disposable emails', () => {
  test('uses the bundled list without network', ({ assert, cleanup }) => {
    offline(cleanup)
    const list = createList()

    assert.isAbove(list.size, 5000)
    assert.equal(list.domainOf('john@yopmail.com'), 'yopmail.com')
    assert.equal(list.domainOf('John@MAILINATOR.com'), 'mailinator.com')
    assert.isNull(list.domainOf('john@gmail.com'))
  })

  test('catches subdomains of listed domains', ({ assert }) => {
    const list = createList()

    assert.equal(list.domainOf('john@inbox.mailinator.com'), 'mailinator.com')
    assert.isNull(list.domainOf('john@mailinator.com.example.org'))
  })

  test('ignores anything that is not an email', ({ assert }) => {
    const list = createList()

    for (const input of [
      undefined,
      null,
      42,
      ['john@yopmail.com'],
      '',
      'yopmail.com',
      '@yopmail.com',
    ]) {
      assert.isNull(list.domainOf(input))
    }
  })

  test('keeps the bundled list when the refresh fails', async ({ assert, cleanup }) => {
    offline(cleanup)
    const list = createList()
    await list.refresh()

    assert.isTrue(list.isDisposable('john@mailinator.com'))
  })

  test('adds the remote domains on refresh', async ({ assert, cleanup }) => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = async () => new Response('brand-new-trash.example\n')
    cleanup(() => {
      globalThis.fetch = originalFetch
    })

    const list = createList()
    await list.refresh()

    assert.isTrue(list.isDisposable('john@brand-new-trash.example'))
    assert.isTrue(list.isDisposable('john@yopmail.com'))
  })

  test('accepts domains of your own', ({ assert }) => {
    const list = createList()
    list.add('Competitor-Trash.io')

    assert.isTrue(list.isDisposable('john@competitor-trash.io'))
  })
})
