// The signed cookie that remembers a staging Basic Auth login. `basic-auth.mts` decides when it is
// issued and accepted; this module owns its format and keeps it away from everything downstream.
//
// Value: `v1.<expiry in Unix seconds>.<hex HMAC-SHA256>`. The HMAC key is the `user:password`
// entry that logged in, so removing that entry from the list ends its cookies.

export const STAGING_LOGIN_COOKIE_NAME = '__Host-vouchington-staging-login'
export const STAGING_LOGIN_LIFETIME_SECONDS = 30 * 24 * 60 * 60

const VERSION = 'v1'
// Fixed widths bound the length of a value worth verifying.
const VALUE_RE = /^v1\.([1-9]\d{9})\.([0-9a-f]{64})$/
const encoder = new TextEncoder()

const nowSeconds = (): number => Math.floor(Date.now() / 1000)

const signedMessage = (expiry: number): Uint8Array<ArrayBuffer> =>
  encoder.encode(`vouchington-staging-login.${VERSION}.${expiry}`)

const importKey = (credential: string): Promise<CryptoKey> =>
  crypto.subtle.importKey(
    'raw',
    encoder.encode(credential),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign', 'verify'],
  )

/** The `Set-Cookie` value that remembers a login made with `credential`. Never log it. */
export async function createStagingLoginSetCookie(credential: string): Promise<string> {
  const expiry = nowSeconds() + STAGING_LOGIN_LIFETIME_SECONDS
  const key = await importKey(credential)
  const signature = new Uint8Array(await crypto.subtle.sign('HMAC', key, signedMessage(expiry)))
  const hex = Array.from(signature, byte => byte.toString(16).padStart(2, '0')).join('')
  return `${STAGING_LOGIN_COOKIE_NAME}=${VERSION}.${expiry}.${hex}; Max-Age=${STAGING_LOGIN_LIFETIME_SECONDS}; Path=/; Secure; HttpOnly; SameSite=Lax`
}

/**
 * True when the request carried exactly one unexpired cookie value signed by one of `credentials`.
 * An expiry further ahead than the lifetime was not issued by this code and is rejected.
 */
export async function hasValidStagingLogin(
  values: readonly string[],
  credentials: ReadonlySet<string>,
): Promise<boolean> {
  const [value, ...duplicates] = values
  if (value === undefined || duplicates.length > 0) return false
  const match = VALUE_RE.exec(value)
  if (!match) return false
  const expiry = Number(match[1])
  const now = nowSeconds()
  if (expiry <= now || expiry > now + STAGING_LOGIN_LIFETIME_SECONDS) return false
  const signature = Uint8Array.from(match[2]!.match(/../g)!, pair => Number.parseInt(pair, 16))
  const message = signedMessage(expiry)
  const matches = await Promise.all(
    Array.from(credentials, async credential =>
      crypto.subtle.verify('HMAC', await importKey(credential), signature, message),
    ),
  )
  return matches.includes(true)
}

/**
 * Removes the staging login cookie from the request, so sessions, caches and origins never see it,
 * and returns every value it carried. Other cookies keep their exact bytes, and a `cookie` header
 * left empty is deleted so an anonymous request stays cacheable.
 */
export function takeStagingLoginCookie(request: Request): {
  request: Request
  loginCookies: string[]
} {
  const loginCookies: string[] = []
  const kept: string[] = []
  for (const pair of request.headers.get('cookie')?.split(';') ?? []) {
    const separator = pair.indexOf('=')
    const name = separator === -1 ? pair : pair.slice(0, separator)
    if (name.trim() !== STAGING_LOGIN_COOKIE_NAME) kept.push(pair)
    else loginCookies.push(separator === -1 ? '' : pair.slice(separator + 1).trim())
  }
  if (loginCookies.length === 0) return { request, loginCookies }
  const headers = new Headers(request.headers)
  const remaining = kept.join(';')
  if (remaining.trim()) headers.set('cookie', remaining)
  else headers.delete('cookie')
  return { request: new Request(request, { headers }), loginCookies }
}
