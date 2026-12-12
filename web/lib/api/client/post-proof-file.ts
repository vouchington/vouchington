export const PROOF_MAX_BYTES = 1024 * 1024
export const PROOF_TYPES = ['image/png', 'image/jpeg', 'application/pdf']
/** The file input `accept` value for proof files. */
export const PROOF_ACCEPT = PROOF_TYPES.join(',')

export type ProofFileProblem = 'empty' | 'too-large' | 'unsupported-type'

/** Browser pre-check for a proof file; the server stays authoritative. Null when the file passes. */
export function validateProofFile(
  file: Pick<File, 'size' | 'type'> | null,
): ProofFileProblem | null {
  if (!file) return null
  if (file.size === 0) return 'empty'
  if (file.size > PROOF_MAX_BYTES) return 'too-large'
  if (!PROOF_TYPES.includes(file.type)) return 'unsupported-type'
  return null
}
