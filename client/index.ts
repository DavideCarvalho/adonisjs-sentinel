/**
 * Sentinel browser client.
 *
 * Generates the `x-fp-token` header checked by the Sentinel middleware
 * when `fingerprint.enabled` is true.
 *
 * @example
 * import { createSentinel } from '@maximemrf/adonisjs-sentinel/client'
 *
 * const sentinel = createSentinel({ key: import.meta.env.VITE_SENTINEL_FINGERPRINT_KEY })
 *
 * // Option A: drop-in fetch
 * await sentinel.fetch('/api/v1/auth/login', { method: 'POST', body })
 *
 * // Option B: manual header
 * const headers = await sentinel.headers()
 *
 * // Option C: axios
 * sentinel.installAxios(axios)
 *
 * // Option D: Inertia v3 (no axios)
 * import { http } from '@inertiajs/react'
 * sentinel.installInertia(http)
 */

import type { FingerprintSignals } from '../src/fpscanner/types.js'
import { collectLiveSignals, collectSignals } from './fpscanner/collect.js'
import { HEADER_NAME, encryptPayload, type SentinelPayload } from './token.js'
import {
  inertiaRequestHandler,
  type InertiaHttpLike,
  type InstallInertiaOptions,
} from './inertia.js'

export type { SentinelPayload } from './token.js'
export type { FingerprintSignals } from '../src/fpscanner/types.js'
export { encryptPayload } from './token.js'
export type { InertiaHttpLike, InertiaRequest, InstallInertiaOptions } from './inertia.js'

export interface SentinelClientOptions {
  /**
   * Must match `fingerprint.encryptionKey` on the server. Anything shipped
   * to the browser is public: this key is obfuscation, not a secret.
   */
  key: string
  /** @default 'x-fp-token' */
  headerName?: string
}

/** Minimal structural type so we do not depend on axios. */
interface AxiosLike {
  interceptors: {
    request: {
      use(onFulfilled: (config: any) => any | Promise<any>): number
      eject(id: number): void
    }
  }
}

export interface SentinelClient {
  /** Builds the raw payload (useful for debugging). */
  payload(): Promise<SentinelPayload>
  /** Returns a fresh encrypted token. Call it per request: each token is accepted once. */
  token(): Promise<string>
  /** Returns `{ [headerName]: token }`, ready to spread into any headers object. */
  headers(): Promise<Record<string, string>>
  /** `fetch` with the token header injected. */
  fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>
  /** Registers an axios request interceptor. Returns a function that removes it. */
  installAxios(instance: AxiosLike): () => void
  /**
   * Registers a request handler on the `http` client of Inertia v3. By
   * default, every request but GET and HEAD gets a token. Returns a
   * function that removes it.
   */
  installInertia(http: InertiaHttpLike, options?: InstallInertiaOptions): () => void
}

/** 128 random bits, hex encoded. */
function createNonce(): string {
  const bytes = new Uint8Array(16)
  crypto.getRandomValues(bytes)
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
}

/** The iframe signal needs `document.body`. */
function domReady(): Promise<void> {
  if (document.readyState !== 'loading') return Promise.resolve()
  return new Promise((resolve) => {
    document.addEventListener('DOMContentLoaded', () => resolve(), { once: true })
  })
}

export function createSentinel(options: SentinelClientOptions): SentinelClient {
  const key = options.key
  const headerName = options.headerName ?? HEADER_NAME

  let signalsPromise: Promise<FingerprintSignals> | null = null

  /**
   * FPScanner takes up to a few seconds (Worker, WebGPU, media devices):
   * the signals are collected once per page.
   */
  function getSignals(): Promise<FingerprintSignals> {
    if (signalsPromise) return signalsPromise
    signalsPromise = domReady().then(collectSignals)
    // Allow a retry if collection failed
    signalsPromise.catch(() => {
      signalsPromise = null
    })
    return signalsPromise
  }

  async function payload(): Promise<SentinelPayload> {
    const signals = await getSignals()
    // A driver can attach after the page load: automation signals and agents are collected again
    const live = await collectLiveSignals()

    return {
      time: Date.now(),
      nonce: createNonce(),
      signals: { ...signals, automation: live.automation },
      agents: Array.isArray(live.agents) ? live.agents : [],
    }
  }

  async function token(): Promise<string> {
    return encryptPayload(await payload(), key)
  }

  async function headers(): Promise<Record<string, string>> {
    return { [headerName]: await token() }
  }

  async function sentinelFetch(input: RequestInfo | URL, init: RequestInit = {}) {
    const merged = new Headers(init.headers)
    merged.set(headerName, await token())
    return fetch(input, { ...init, headers: merged })
  }

  function installAxios(instance: AxiosLike): () => void {
    const id = instance.interceptors.request.use(async (config) => {
      const value = await token()
      if (config.headers && typeof config.headers.set === 'function') {
        config.headers.set(headerName, value) // axios >= 1.x AxiosHeaders
      } else {
        config.headers = { ...config.headers, [headerName]: value }
      }
      return config
    })
    return () => instance.interceptors.request.eject(id)
  }

  function installInertia(http: InertiaHttpLike, installOptions: InstallInertiaOptions = {}) {
    return http.onRequest(inertiaRequestHandler(token, headerName, installOptions.only))
  }

  // Warm up the signals so the first request is not delayed
  if (typeof window !== 'undefined') {
    void getSignals().catch(() => {})
  }

  return {
    payload,
    token,
    headers,
    fetch: sentinelFetch,
    installAxios,
    installInertia,
  }
}
