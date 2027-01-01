import { createHmac, timingSafeEqual } from 'node:crypto'

const SIGNATURE_PATTERN = /^(sha1|sha256|sha384|sha512)=([0-9a-f]+)$/i

/**
 * Checks a delivery's `X-Hub-Signature`. SHA-1 stays accepted because Google's hub, which serves
 * YouTube, signs with it. A delivery can only cause a fetch, never supply content.
 */
export function isValidWebsubSignature(
  header: string | undefined,
  body: Buffer,
  secret: string,
): boolean {
  const match = SIGNATURE_PATTERN.exec(header ?? '')
  if (!match) return false
  const expected = createHmac(match[1]!.toLowerCase(), secret).update(body).digest()
  const actual = Buffer.from(match[2]!, 'hex')
  return actual.length === expected.length && timingSafeEqual(actual, expected)
}
