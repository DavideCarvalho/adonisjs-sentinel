/**
 * Classic HTML forms (`<form method="POST">`): the browser cannot add a header
 * to them, so the token travels in a hidden field, added at submit time.
 */

/** Attributes of a submit button that override those of its form. */
const OVERRIDES = ['action', 'method', 'enctype', 'target'] as const

/** Attribute of the form, or its override on the clicked button. */
function attribute(form: HTMLFormElement, submitter: HTMLElement | null, name: string) {
  // Not `form.action`: a field named "action" would shadow it
  return submitter?.getAttribute(`form${name}`) ?? form.getAttribute(name)
}

/**
 * Only POST (a GET would put the token in the URL), and only to the same
 * origin (another site has no use for it).
 */
function canCarryToken(form: HTMLFormElement, submitter: HTMLElement | null): boolean {
  if (attribute(form, submitter, 'method')?.toLowerCase() !== 'post') {
    return false
  }
  const action = attribute(form, submitter, 'action') || location.href
  try {
    return new URL(action, document.baseURI).origin === location.origin
  } catch {
    return false
  }
}

function addHiddenField(form: HTMLFormElement, name: string, value: string) {
  const input = document.createElement('input')
  input.type = 'hidden'
  input.name = name
  input.value = value
  form.append(input)
  return input
}

/**
 * Submits without firing `submit` again: the listeners of the app already
 * ran. `submit()` ignores the clicked button, so its name, value and
 * overrides are carried over.
 */
function submitForm(
  form: HTMLFormElement,
  submitter: HTMLElement | null,
  fields: Array<[name: string, value: string]>
) {
  const previous = OVERRIDES.map((name) => [name, form.getAttribute(name)] as const)
  for (const name of OVERRIDES) {
    const override = submitter?.getAttribute(`form${name}`)
    if (typeof override === 'string') form.setAttribute(name, override)
  }
  const inputs = fields.map(([name, value]) => addHiddenField(form, name, value))

  try {
    // Not `form.submit()`: a button named "submit" would shadow it
    HTMLFormElement.prototype.submit.call(form)
  } finally {
    // The data is already read. Leave the form as it was, for the back button
    for (const input of inputs) input.remove()
    for (const [name, value] of previous) {
      if (value === null) form.removeAttribute(name)
      else form.setAttribute(name, value)
    }
  }
}

/**
 * `submit` listener of `installForms`. `headers` never rejects and is bounded
 * in time: without a token, the form is still sent.
 */
export function formSubmitHandler(
  headers: () => Promise<Record<string, string>>,
  selector: string
) {
  const pending = new WeakSet<HTMLFormElement>()

  return async (event: SubmitEvent): Promise<void> => {
    const form = event.target as HTMLFormElement
    const submitter = event.submitter

    // Already handled by the app (fetch, htmx, a refused confirm())
    if (event.defaultPrevented || !form.matches(selector) || !canCarryToken(form, submitter)) {
      return
    }

    event.preventDefault()
    // Double click while the token is being built: sent once
    if (pending.has(form)) return
    pending.add(form)

    // Read now: the app may disable the button meanwhile
    const name = submitter?.getAttribute('name')
    const fields: Array<[string, string]> = name
      ? [[name, submitter!.getAttribute('value') ?? '']]
      : []

    try {
      const token = Object.entries(await headers()).map(([header, value]): [string, string] => [
        header.toLowerCase(),
        value,
      ])
      submitForm(form, submitter, [...fields, ...token])
    } finally {
      pending.delete(form)
    }
  }
}
