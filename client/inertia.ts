import { isSameOrigin } from './origin.js'

/**
 * Minimal structural type of the `http` client of Inertia v3
 * (`import { http } from '@inertiajs/react'`), so we do not depend on it.
 */
export interface InertiaHttpLike {
  onRequest(handler: (config: any) => any | Promise<any>): () => void
}

/** The part of an Inertia request config Sentinel reads. */
export interface InertiaRequest {
  method: string
  url: string
}

export interface InstallInertiaOptions {
  /**
   * Requests that get a token. Building one collects live signals, so by
   * default only the requests that change something get it (every method
   * but GET and HEAD), to the origin of the page: logins, signups, forms.
   * `useHttp` can call any URL. Pass your own filter to protect other routes,
   * to skip some, or to reach your API on another origin. It replaces the
   * default one.
   */
  only?: (request: InertiaRequest) => boolean
}

/** Every method but GET and HEAD. */
export function isMutation(request: InertiaRequest): boolean {
  const method = String(request.method).toUpperCase()
  return method !== 'GET' && method !== 'HEAD'
}

/** Default of `only`. */
function needsToken(request: InertiaRequest): boolean {
  return isMutation(request) && isSameOrigin(request.url)
}

/**
 * Request handler of `installInertia`: adds a fresh token header to the
 * requests kept by `only`, leaves the others untouched.
 */
export function inertiaRequestHandler(
  tokenHeaders: () => Promise<Record<string, string>>,
  only: (request: InertiaRequest) => boolean = needsToken
) {
  return async <Config extends InertiaRequest & { headers?: Record<string, unknown> }>(
    config: Config
  ): Promise<Config> => {
    if (!only(config)) {
      return config
    }
    return { ...config, headers: { ...config.headers, ...(await tokenHeaders()) } }
  }
}
