import { describe, expect, it } from 'vitest'
import { POST_PROOF_FILE_ACCEPT, postProofFileRejection } from './proof-file'

const ONE_MIB = 1024 * 1024

describe('postProofFileRejection', () => {
  it.each([
    ['empty', { size: 0, type: 'application/pdf' }, 'empty'],
    ['oversized', { size: ONE_MIB + 1, type: 'image/png' }, 'oversized'],
    ['unsupported', { size: 1, type: 'text/plain' }, 'unsupported'],
    ['empty and unsupported', { size: 0, type: 'text/html' }, 'empty'],
    ['oversized and unsupported', { size: ONE_MIB + 1, type: 'text/html' }, 'oversized'],
  ] as const)('rejects a %s file', (_label, file, rejection) => {
    expect(postProofFileRejection(file)).toBe(rejection)
  })

  it.each(['image/png', 'image/jpeg', 'application/pdf'] as const)(
    'accepts a %s file up to 1 MiB',
    type => {
      expect(postProofFileRejection({ size: 1, type })).toBeNull()
      expect(postProofFileRejection({ size: ONE_MIB, type })).toBeNull()
    },
  )

  it('names the same types the file picker offers', () => {
    expect(POST_PROOF_FILE_ACCEPT).toBe('image/png,image/jpeg,application/pdf')
  })
})
