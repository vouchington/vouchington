import { createHmac } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { isValidWebsubSignature } from '../signature.mts'

// RFC 4231, test case 2.
const SECRET = 'Jefe'
const BODY = Buffer.from('what do ya want for nothing?')
const SHA256 = '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843'
// Google's hub still signs with SHA-1.
const SHA1 = createHmac('sha1', SECRET).update(BODY).digest('hex')

describe('isValidWebsubSignature', () => {
  it('accepts a signature made with the shared secret', () => {
    expect(isValidWebsubSignature(`sha256=${SHA256}`, BODY, SECRET)).toBe(true)
    expect(isValidWebsubSignature(`sha1=${SHA1}`, BODY, SECRET)).toBe(true)
  })

  it('rejects a missing, malformed, mislabeled or wrong signature', () => {
    const invalid = [
      undefined,
      '',
      SHA256,
      `md5=${SHA256}`,
      `sha256=${SHA1}`,
      `sha256=${SHA256.slice(0, -2)}`,
      `sha256=${SHA256.slice(0, -2)}00`,
    ]
    expect(invalid.filter(header => isValidWebsubSignature(header, BODY, SECRET))).toEqual([])
    expect(isValidWebsubSignature(`sha256=${SHA256}`, Buffer.from('changed'), SECRET)).toBe(false)
    expect(isValidWebsubSignature(`sha256=${SHA256}`, BODY, 'other')).toBe(false)
  })
})
