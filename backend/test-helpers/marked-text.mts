import { expect } from 'vitest'

/** Matches `value` inside the external-content marker of an MCP result. */
export function markedText(value: string): unknown {
  return expect.stringMatching(
    new RegExp(`^<external-content[^>]*>\\s*${RegExp.escape(value)}\\s*</external-content>`),
  )
}
