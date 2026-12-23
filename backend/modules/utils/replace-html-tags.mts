/**
 * Replaces each `<...>` with `replacement`. A `<` with no `>` after it is kept.
 * The regex `/<[^>]*>/g` does the same, but rescans the rest of the text for every unclosed `<`,
 * so text from outside can make it take quadratic time.
 */
export function replaceHtmlTags(text: string, replacement: string): string {
  let output = ''
  let position = 0
  while (true) {
    const start = text.indexOf('<', position)
    const end = start === -1 ? -1 : text.indexOf('>', start)
    if (end === -1) return output + text.slice(position)
    output += text.slice(position, start) + replacement
    position = end + 1
  }
}
