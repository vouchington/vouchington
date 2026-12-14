/** Allow one token per ASCII key character, JSON punctuation and room for formatting. */
export function topicOutputBudget(candidates: readonly { key: string }[]) {
  const tokens = candidates.reduce((sum, c) => sum + c.key.length + 8, 1024)
  return tokens > 32000 ? null : Math.max(4096, tokens)
}
