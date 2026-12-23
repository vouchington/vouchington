/**
 * Replaces every character of fenced, indented, and inline Markdown code with a space, keeping the
 * result the same length as `input` so indexes into either string stay interchangeable.
 */
export function maskMarkdownCode(input: string): string {
  const masked = input.split('')
  const container = / {0,3}>[ \t]*| {0,3}(?:[-+*]|\d{1,9}[.)])[ \t]+/y
  let fence: { prefix: number[]; marker: string } | undefined
  for (const line of input.matchAll(/^[^\n]*(?:\n|$)/gm)) {
    const text = line[0]
    const start = line.index!
    let offset = 0
    if (fence) {
      const content = afterPrefix(text, fence.prefix)
      if (content !== null || !text.trim()) {
        masked.fill(' ', start, start + text.length)
        const closing = content?.trimStart()
        if (closing?.startsWith(fence.marker) && content !== null) {
          const indent = content.slice(0, content.length - closing.length)
          let end = fence.marker.length
          while (closing[end] === fence.marker[0]) end++
          if (/^ {0,3}$/.test(indent) && /^[ \t\r]*\n?$/.test(closing.slice(end))) fence = undefined
        }
        continue
      }
      fence = undefined
    }
    // Consume each container once. Zero denotes a quote, positive widths a list.
    const prefix: number[] = []
    let onlyQuotes = true
    let token: RegExpExecArray | null
    container.lastIndex = 0
    while ((token = container.exec(text))) {
      const quote = token[0].includes('>')
      if (!quote) onlyQuotes = false
      if (onlyQuotes && />[ \t]? {4}/.test(token[0])) {
        masked.fill(' ', start, start + text.replace(/\n$/, '').length)
        onlyQuotes = false
      }
      prefix.push(quote ? 0 : token[0].length)
      offset = container.lastIndex
    }
    const rest = text.slice(offset)
    const opening = /^ {0,3}(`{3,}|~{3,})/.exec(rest)
    if (!opening) continue
    const marker = opening[1]!
    if (marker[0] === '`' && rest.slice(opening[0].length).includes('`')) continue
    fence = { prefix, marker }
    masked.fill(' ', start, start + text.length)
  }
  for (const [start, end] of indentedCodeBlockRanges(input)) masked.fill(' ', start, end)
  for (const span of masked.join('').matchAll(/(?<!`)(`+)(?!`)([\s\S]*?)(?<!`)\1(?!`)/g)) {
    masked.fill(' ', span.index!, span.index! + span[0].length)
  }
  return masked.join('')
}

// Match the opening containers without retrying whitespace partitions.
function afterPrefix(text: string, prefix: readonly number[]): string | null {
  let offset = 0
  for (const [index, width] of prefix.entries()) {
    if (width) {
      if (offset + width > text.length || !text.startsWith(' '.repeat(width), offset))
        return text.slice(offset).trim() ? null : ''
      offset += width
    } else {
      const quote = /^ {0,3}>[ \t]*/.exec(text.slice(offset))
      if (!quote) return null
      offset += quote[0].length
      // The quote also took the indentation of the lists directly inside it, so give that back.
      const spaces = quote[0].length - quote[0].trimEnd().length
      const nextQuote = prefix.indexOf(0, index + 1)
      const lists = prefix.slice(index + 1, nextQuote === -1 ? undefined : nextQuote)
      offset -= Math.min(
        spaces,
        lists.reduce((sum, listWidth) => sum + listWidth, 0),
      )
    }
  }
  return text.slice(offset)
}

function indentedCodeBlockRanges(input: string): Array<readonly [number, number]> {
  const ranges: Array<readonly [number, number]> = []
  let inCodeBlock = false
  let previous: string | undefined
  // Width of the list marker that a following indented line may belong to.
  let listWidth: number | undefined
  for (const line of input.matchAll(/^[^\n]*(?:\n|$)/gm)) {
    if (line[0] === '') continue
    const content = line[0].replace(/\n$/, '')
    const isBlank = !content.trim()
    if (!(inCodeBlock && isBlank)) {
      inCodeBlock =
        /^(?: {4}| {0,3}\t)/.test(content) &&
        (inCodeBlock || canStartIndentedCodeBlock(content, previous, listWidth))
      if (inCodeBlock) ranges.push([line.index!, line.index! + content.length])
    }
    previous = content
    if (isBlank) continue
    const marker = /^( {0,3})(?:[-+*]|\d{1,9}[.)])( +)/.exec(content)
    if (marker) listWidth = marker[0].length
    else if (!content.startsWith(' ')) listWidth = undefined
  }
  return ranges
}

function canStartIndentedCodeBlock(
  content: string,
  previous: string | undefined,
  listWidth: number | undefined,
): boolean {
  if (previous === undefined) return true
  if (!previous.trim()) {
    return listWidth === undefined || /^ */.exec(content)![0].length >= listWidth + 4
  }
  return /^(?: {0,3}#{1,6}(?:[ \t]|$)| {0,3}(?:`{3,}|~{3,})| {0,3}(?:[-*_][ \t]*){3,})/.test(
    previous,
  )
}
