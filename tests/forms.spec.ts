import { test } from '@japa/runner'
import { createSentinel as createClient } from '../client/index.js'
import { formSubmitHandler } from '../client/forms.js'
import type { SentinelConfigInput } from '../src/types.js'
import {
  KEY,
  createContext,
  createSentinel,
  fakeSession,
  fingerprintToken,
  protect,
  run,
} from './helpers.js'

/**
 * Request of a classic form, with the body frozen like the bodyparser does.
 */
function formContext(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const ctx = createContext({ headers: { accept: 'text/html', ...headers } })
  ctx.request.setInitialBody(body)
  return ctx
}

function withFingerprint(config: SentinelConfigInput = {}) {
  return createSentinel({
    ...config,
    fingerprint: { enabled: true, encryptionKey: KEY, ...config.fingerprint },
  })
}

test.group('HTML forms | server', () => {
  test('reads the token of the hidden field', async ({ assert }) => {
    const ctx = formContext({ 'email': 'jane@example.com', 'x-fp-token': await fingerprintToken() })

    assert.isTrue(await run(protect(withFingerprint()), ctx))
    assert.lengthOf(ctx.sentinel!.matches, 0)
    assert.exists(ctx.sentinel!.fingerprint)
  })

  test('removes the field from the input and from what the session flashes', async ({ assert }) => {
    const body = { 'email': 'jane@example.com', 'x-fp-token': await fingerprintToken() }
    const ctx = formContext(body)

    await run(protect(withFingerprint()), ctx, ({ request }) => {
      assert.deepEqual(request.all(), { email: 'jane@example.com' })
      assert.deepEqual(request.body(), { email: 'jane@example.com' })
      assert.deepEqual(request.original(), { email: 'jane@example.com' })
    })
  })

  test('removes the field when the request is skipped or the check is off', async ({ assert }) => {
    for (const sentinel of [withFingerprint({ skip: () => true }), createSentinel()]) {
      const ctx = formContext({ 'email': 'jane@example.com', 'x-fp-token': 'anything' })
      assert.isTrue(await run(protect(sentinel), ctx))
      assert.deepEqual(ctx.request.original(), { email: 'jane@example.com' })
    }
  })

  test('accepts the token of a form once', async ({ assert }) => {
    const sentinel = withFingerprint()
    const token = await fingerprintToken()
    await run(protect(sentinel), formContext({ 'x-fp-token': token }))

    const replay = formContext({ 'x-fp-token': token })
    await assert.rejects(() => run(protect(sentinel), replay))
    assert.equal(replay.sentinel!.matches[0].reason, 'E_FP_TOKEN_REPLAYED')
  })

  test('a field sent twice is a missing token', async ({ assert }) => {
    const ctx = formContext({ 'x-fp-token': [await fingerprintToken(), 'b'] })
    await assert.rejects(() => run(protect(withFingerprint()), ctx))
    assert.equal(ctx.sentinel!.matches[0].reason, 'E_FP_TOKEN_MISSING')
    assert.deepEqual(ctx.request.original(), {})
  })

  test('the header wins, and a custom header name works', async ({ assert }) => {
    const both = formContext({ 'x-fp-token': 'bad' }, { 'x-fp-token': await fingerprintToken() })
    assert.isTrue(await run(protect(withFingerprint()), both))

    const custom = formContext({ 'x-custom': await fingerprintToken() })
    const sentinel = withFingerprint({ fingerprint: { headerName: 'X-Custom' } as any })
    assert.isTrue(await run(protect(sentinel), custom))
  })

  test('a blocked form flashes no token', async ({ assert }) => {
    const ctx = formContext({ 'email': 'jane@example.com', 'x-fp-token': 'forged' })
    const session = fakeSession(ctx)
    let input: unknown
    session.flashExcept = () => {
      input = ctx.request.original()
    }
    const error = await run(protect(withFingerprint()), ctx).catch((e) => e)
    await error.handle(error, ctx)
    assert.deepEqual(input, { email: 'jane@example.com' })
  })
})

/**
 * Just enough DOM for the submit handler. The real one is covered by hand in
 * a browser.
 */
class FakeElement {
  constructor(public attributes: Record<string, string> = {}) {}
  getAttribute(name: string) {
    return this.attributes[name] ?? null
  }
  setAttribute(name: string, value: string) {
    this.attributes[name] = value
  }
  removeAttribute(name: string) {
    delete this.attributes[name]
  }
}

class FakeForm extends FakeElement {
  inputs: any[] = []
  sent: Array<{ fields: Record<string, string>; attributes: Record<string, string> }> = []
  matches(selector: string) {
    return selector === 'form'
  }
  append(input: any) {
    input.remove = () => this.inputs.splice(this.inputs.indexOf(input), 1)
    this.inputs.push(input)
  }
  submit() {
    const fields = Object.fromEntries(this.inputs.map((input) => [input.name, input.value]))
    this.sent.push({ fields, attributes: { ...this.attributes } })
  }
}

function submitEvent(form: FakeForm, submitter: FakeElement | null = null) {
  return {
    target: form,
    submitter,
    defaultPrevented: false,
    preventDefault() {
      this.defaultPrevented = true
    },
  } as any
}

test.group('HTML forms | client', (group) => {
  group.each.setup(() => {
    const names = ['document', 'location', 'HTMLFormElement'] as const
    const original = names.map((name) => Object.getOwnPropertyDescriptor(globalThis, name))
    const define = (name: string, value: unknown) =>
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true })

    define('document', { baseURI: 'https://app.test/login', createElement: () => ({}) })
    define('location', { href: 'https://app.test/login', origin: 'https://app.test' })
    define('HTMLFormElement', FakeForm)
    return () => {
      for (const [i, name] of names.entries()) {
        if (original[i]) Object.defineProperty(globalThis, name, original[i])
        else delete (globalThis as any)[name]
      }
    }
  })

  const headers = async () => ({ 'x-fp-token': 'fresh' })

  test('sends the form with a token, then leaves it as it was', async ({ assert }) => {
    const form = new FakeForm({ method: 'POST', action: '/login' })
    const event = submitEvent(form)
    await formSubmitHandler(headers, 'form')(event)

    assert.isTrue(event.defaultPrevented)
    assert.lengthOf(form.sent, 1)
    assert.deepEqual(form.sent[0].fields, { 'x-fp-token': 'fresh' })
    assert.lengthOf(form.inputs, 0)
  })

  test('leaves the other forms alone', async ({ assert }) => {
    const handle = formSubmitHandler(headers, 'form')
    const untouched = [
      new FakeForm({ action: '/search' }),
      new FakeForm({ method: 'GET', action: '/search' }),
      new FakeForm({ method: 'POST', action: 'https://other.test/login' }),
      new FakeForm({ method: 'POST', action: 'http://[' }),
    ]
    for (const form of untouched) {
      const event = submitEvent(form)
      await handle(event)
      assert.isFalse(event.defaultPrevented)
      assert.lengthOf(form.sent, 0)
    }

    const unmatched = submitEvent(new FakeForm({ method: 'POST' }))
    await formSubmitHandler(headers, '#login')(unmatched)
    assert.isFalse(unmatched.defaultPrevented)

    const handled = submitEvent(new FakeForm({ method: 'POST' }))
    handled.defaultPrevented = true
    await handle(handled)
    assert.lengthOf(handled.target.sent, 0)
  })

  test('sends a double click once', async ({ assert }) => {
    const handle = formSubmitHandler(headers, 'form')
    const form = new FakeForm({ method: 'post' })
    const second = submitEvent(form)
    await Promise.all([handle(submitEvent(form)), handle(second)])

    assert.isTrue(second.defaultPrevented)
    assert.lengthOf(form.sent, 1)
  })

  test('keeps the clicked button and its overrides', async ({ assert }) => {
    const form = new FakeForm({ method: 'post', action: '/save' })
    const button = new FakeElement({ name: 'intent', value: 'draft', formaction: '/drafts' })
    await formSubmitHandler(headers, 'form')(submitEvent(form, button))

    assert.deepEqual(form.sent[0].fields, { 'intent': 'draft', 'x-fp-token': 'fresh' })
    assert.equal(form.sent[0].attributes.action, '/drafts')
    assert.equal(form.attributes.action, '/save')
  })

  test('sends the form without a token when it cannot be built in time', async ({
    assert,
    cleanup,
  }) => {
    // The page never finishes loading: the collection never starts
    Object.assign((globalThis as any).document, {
      readyState: 'loading',
      addEventListener: () => {},
    })
    const warn = console.warn
    const warnings: unknown[] = []
    console.warn = (...args) => warnings.push(args)
    cleanup(() => {
      console.warn = warn
    })

    const client = createClient({ key: KEY, timeoutMs: 20 })
    await assert.rejects(() => client.token(), /no token after 20 ms/)
    assert.deepEqual(await client.headers(), {})

    const form = new FakeForm({ method: 'post' })
    await formSubmitHandler(client.headers, 'form')(submitEvent(form))
    assert.deepEqual(form.sent[0].fields, {})
    assert.lengthOf(warnings, 2)
  })
})
