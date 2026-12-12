const POST_PROOF_CONTENT_TYPES = ['image/png', 'image/jpeg', 'application/pdf'] as const

/** File-picker accept list. The server still decides from the uploaded bytes. */
export const POST_PROOF_FILE_ACCEPT = POST_PROOF_CONTENT_TYPES.join(',')

const POST_PROOF_MAX_BYTES = 1024 * 1024

const postProofContentTypes: ReadonlySet<string> = new Set(POST_PROOF_CONTENT_TYPES)

export type PostProofFileRejection = 'empty' | 'oversized' | 'unsupported'

export function postProofFileRejection(file: {
  size: number
  type: string
}): PostProofFileRejection | null {
  if (file.size === 0) return 'empty'
  if (file.size > POST_PROOF_MAX_BYTES) return 'oversized'
  if (!postProofContentTypes.has(file.type)) return 'unsupported'
  return null
}
