import { readFileSync } from 'node:fs'
import type { Logger } from '@adonisjs/core/logger'

/**
 * Snapshot of github.com/disposable-email-domains/disposable-email-domains
 * (CC0), bundled so the check works offline and from the first request.
 */
const BUNDLED_LIST = new URL('../../data/disposable_email_domains.txt', import.meta.url)

export const DISPOSABLE_DOMAINS_SOURCE =
  'https://raw.githubusercontent.com/disposable-email-domains/disposable-email-domains/main/disposable_email_blocklist.conf'

export function parseDomains(text: string): string[] {
  return text
    .split('\n')
    .map((domain) => domain.trim().toLowerCase())
    .filter((domain) => domain.length > 0 && !domain.startsWith('#'))
}

/**
 * Disposable email domains, in memory. The bundled list is read on first
 * use, `refresh()` adds the latest remote list.
 */
export class DisposableEmails {
  #domains?: Set<string>

  constructor(private logger: Logger) {}

  get size() {
    return this.#load().size
  }

  #load(): Set<string> {
    this.#domains ??= new Set(parseDomains(readFileSync(BUNDLED_LIST, 'utf8')))
    return this.#domains
  }

  /**
   * Adds the domains of the remote list. A failed download keeps the
   * current list. Never throws.
   */
  async refresh(timeoutMs = 10_000): Promise<void> {
    try {
      const response = await fetch(DISPOSABLE_DOMAINS_SOURCE, {
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}`)
      }

      const domains = this.#load()
      for (const domain of parseDomains(await response.text())) {
        domains.add(domain)
      }
      this.logger.info(`[Sentinel] Disposable domains refreshed (${domains.size} domains)`)
    } catch (error) {
      this.logger.warn(
        `[Sentinel] Failed to refresh disposable domains, keeping the bundled list: ${(error as Error).message}`
      )
    }
  }

  /**
   * Adds domains of your own.
   */
  add(...domains: string[]) {
    const known = this.#load()
    for (const domain of domains) {
      known.add(domain.trim().toLowerCase())
    }
  }

  /**
   * Disposable domain of the email, or null. Subdomains of a listed domain
   * are disposable too (`x.mailinator.com`). Invalid input returns null and
   * is left to the validation of the app.
   */
  domainOf(email: unknown): string | null {
    if (typeof email !== 'string') {
      return null
    }

    const at = email.lastIndexOf('@')
    if (at < 1) {
      return null
    }

    const domains = this.#load()
    const labels = email
      .slice(at + 1)
      .trim()
      .toLowerCase()
      .replace(/\.$/, '')
      .split('.')

    for (let i = 0; i < labels.length - 1; i++) {
      const candidate = labels.slice(i).join('.')
      if (domains.has(candidate)) {
        return candidate
      }
    }
    return null
  }

  isDisposable(email: unknown): boolean {
    return this.domainOf(email) !== null
  }
}
