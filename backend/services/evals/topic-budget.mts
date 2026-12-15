/** Allow one token per ASCII key character, JSON punctuation and room for formatting. */
export function topicOutputBudget(candidates: readonly { key: string }[]) {
  const tokens = candidates.reduce((sum, c) => sum + c.key.length + 8, 1024)
  return tokens > 32000 ? null : Math.max(4096, tokens)
}

/** Allow one token per ASCII key character, JSON score entry overhead, and room for `none`. */
export function storyChoiceOutputBudget(candidates: readonly { key: string }[]) {
  const tokens = candidates.reduce((sum, c) => sum + c.key.length + 40, 1024 + 48)
  return tokens > 32000 ? null : Math.max(4096, tokens)
}
