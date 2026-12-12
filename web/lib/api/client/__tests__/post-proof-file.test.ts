import { describe, expect, it } from 'vitest'
import { PROOF_MAX_BYTES, validateProofFile } from '../post-proof-file'

describe('validateProofFile', () => {
  it.each([
    ['empty', { size: 0, type: 'application/pdf' }, 'empty'],
    ['oversized', { size: PROOF_MAX_BYTES + 1, type: 'image/png' }, 'too-large'],
    ['unsupported', { size: 1, type: 'text/html' }, 'unsupported-type'],
    ['at the size limit', { size: PROOF_MAX_BYTES, type: 'image/jpeg' }, null],
    ['valid', { size: 1, type: 'application/pdf' }, null],
  ])('%s file', (_name, file, problem) => {
    expect(validateProofFile(file)).toBe(problem)
  })

  it('treats no file as valid', () => {
    expect(validateProofFile(null)).toBeNull()
  })
})
