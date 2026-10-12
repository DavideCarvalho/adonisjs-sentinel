import { test } from '@japa/runner'
import vine, { errors } from '@vinejs/vine'
import { registerVineRule } from '../src/vine.js'
import { createSentinel } from './helpers.js'

test.group('VineJS rule', (group) => {
  group.setup(() => {
    registerVineRule(createSentinel().disposableEmails)
  })

  test('rejects disposable emails', async ({ assert }) => {
    const validator = vine.create({ email: vine.string().email().notDisposable() })

    const error = await validator.validate({ email: 'john@yopmail.com' }).catch((e) => e)
    assert.instanceOf(error, errors.E_VALIDATION_ERROR)
    assert.deepEqual(error.messages, [
      {
        field: 'email',
        rule: 'notDisposable',
        message: 'The email field must not be a disposable email address',
      },
    ])

    assert.deepEqual(await validator.validate({ email: 'john@gmail.com' }), {
      email: 'john@gmail.com',
    })
  })

  test('reports only the first error of an invalid email', async ({ assert }) => {
    const validator = vine.create({ email: vine.string().email().notDisposable() })

    const error = await validator.validate({ email: 'not-an-email' }).catch((e) => e)
    assert.lengthOf(error.messages, 1)
    assert.equal(error.messages[0].rule, 'email')
  })
})
