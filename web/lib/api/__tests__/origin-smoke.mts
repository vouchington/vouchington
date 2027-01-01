// Exercise standalone Next.js directly, without following the redirect under test.
export function fetchOriginFill(
  port: number,
  path: string,
  nonce: string,
  headers: Record<string, string> = {},
) {
  const origin = new URL(`http://127.0.0.1:${port}`)
  return fetch(new URL(path, origin), {
    redirect: 'manual',
    headers: {
      ...headers,
      'x-voucha-request-kind': 'cache-fill',
      'x-nonce': nonce,
      'content-security-policy': `script-src 'self' 'nonce-${nonce}'`,
    },
    signal: AbortSignal.timeout(30_000),
  })
}
