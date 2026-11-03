/**
 * Minimal structural type of the `http` client of Inertia v3
 * (`import { http } from '@inertiajs/react'`), so we do not depend on it.
 * Inertia v3 sends its requests with its own client: axios is optional.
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
   * but GET and HEAD): logins, signups, forms. Pass your own filter to
   * protect other routes, or to skip some.
   */
  only?: (request: InertiaRequest) => boolean
}

/** Every method but GET and HEAD. */
export function isMutation(request: InertiaRequest): boolean {
  const method = String(request.method).toUpperCase()
  return method !== 'GET' && method !== 'HEAD'
}

/**
 * Request handler of `installInertia`: adds a fresh token header to the
 * requests kept by `only`, leaves the others untouched.
 */
export function inertiaRequestHandler(
  token: () => Promise<string>,
  headerName: string,
  only: (request: InertiaRequest) => boolean = isMutation
) {
  return async <Config extends InertiaRequest & { headers?: Record<string, unknown> }>(
    config: Config
  ): Promise<Config> => {
    if (!only(config)) {
      return config
    }
    return { ...config, headers: { ...config.headers, [headerName]: await token() } }
  }
}
