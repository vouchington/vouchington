import { decryptSecret, encryptSecret } from '@modules/token-secrets'

export type CopyrightEmailReplyHeaders = {
  inReplyTo: string[]
  references: string[]
}

export function copyrightEmailReplyHeaders(input: {
  inReplyTo?: string[]
  replyReferences: string[]
}): CopyrightEmailReplyHeaders {
  return { inReplyTo: input.inReplyTo ?? [], references: input.replyReferences }
}

export function encryptCopyrightEmailReplyHeaders(
  headers: CopyrightEmailReplyHeaders,
  purpose: string,
): string | null {
  if (headers.inReplyTo.length === 0 && headers.references.length === 0) return null
  return encryptSecret(JSON.stringify(headers), purpose)
}

export function decryptCopyrightEmailReplyHeaders(
  ciphertext: string | null,
  purpose: string,
): CopyrightEmailReplyHeaders {
  if (!ciphertext) return { inReplyTo: [], references: [] }
  const parsed = JSON.parse(decryptSecret(ciphertext, purpose)) as {
    inReplyTo?: unknown
    references?: unknown
  }
  return { inReplyTo: stringList(parsed.inReplyTo), references: stringList(parsed.references) }
}

/** Plaintext reply tokens, in header order, used to explain a case match. */
export function normalizedCopyrightEmailReplyValues(headers: CopyrightEmailReplyHeaders): string[] {
  const values: string[] = []
  const seen = new Set<string>()
  for (const value of [...headers.inReplyTo, ...headers.references]) {
    const normalized = normalizeCopyrightEmailReference(value)
    if (!normalized || seen.has(normalized)) continue
    seen.add(normalized)
    values.push(normalized)
  }
  return values
}

/** Only outbound SES lookups use bare ids. Thread tokens retain the full reference. */
export function copyrightSesMessageId(reference: string): string {
  const at = reference.indexOf('@')
  if (at <= 0 || !/^(?:[a-z0-9-]+\.)+amazonses\.com$/i.test(reference.slice(at + 1))) {
    return reference
  }
  return reference.slice(0, at)
}

function normalizeCopyrightEmailReference(reference: string): string {
  const normalized = reference.trim().replace(/\s+/g, ' ')
  return normalized.startsWith('<') && normalized.endsWith('>')
    ? normalized.slice(1, -1).trim()
    : normalized
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) && value.every(item => typeof item === 'string') ? value : []
}
