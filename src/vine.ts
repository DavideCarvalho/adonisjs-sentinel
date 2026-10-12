import vine, { VineString } from '@vinejs/vine'
import type { FieldContext } from '@vinejs/vine/types'
import type { DisposableEmails } from './services/disposable_emails.js'

/**
 * Registers `vine.string().email().notDisposable()`. Called by the
 * provider when @vinejs/vine is installed.
 */
export function registerVineRule(disposableEmails: DisposableEmails) {
  const notDisposable = vine.createRule((value: unknown, _: undefined, field: FieldContext) => {
    if (!field.isValid) {
      return
    }
    if (disposableEmails.isDisposable(value)) {
      field.report(
        'The {{ field }} field must not be a disposable email address',
        'notDisposable',
        field
      )
    }
  })

  VineString.macro('notDisposable', function (this: VineString) {
    return this.use(notDisposable())
  })
}

declare module '@vinejs/vine' {
  interface VineString {
    /**
     * Rejects disposable email domains (mailinator.com, yopmail.com...).
     */
    notDisposable(): this
  }
}
