import assert from 'http-assert'

export const CANDIDATE_KEY_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/

/** Assert unique, non-empty candidate keys and non-blank titles; return the key set. */
export function assertValidCandidateKeys(
  items: readonly { key: string; title: string }[],
  message: string,
): Set<string> {
  const keys = new Set(items.map(c => c.key))
  assert(
    keys.size > 0 &&
      keys.size === items.length &&
      items.every(c => CANDIDATE_KEY_PATTERN.test(c.key) && Boolean(c.title.trim())),
    400,
    message,
  )
  return keys
}
