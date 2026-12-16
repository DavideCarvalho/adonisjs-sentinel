/**
 * Whether a URL, absolute or relative to the page, goes to the origin of the
 * page. Another site has no use for a token, and the extra header would make
 * the browser ask for its permission first (CORS preflight).
 */
export function isSameOrigin(url: string | URL): boolean {
  try {
    return new URL(url, document.baseURI).origin === location.origin
  } catch {
    return false
  }
}
