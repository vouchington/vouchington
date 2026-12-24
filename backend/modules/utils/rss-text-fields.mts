import { readFeedMarkup } from './feed-markup.mts'
import { decodeHtmlEntities } from '@ts-shared/utils/html'

// PostgreSQL cannot store this character in an item, so a body never holds a mark of its own.
const CODE_MARK = '\0'

/**
 * An item's body as text for search, language detection and models: no link or image URLs, and no
 * escapes. An escape would hide text such as `\[INST\]` from the prompt-injection filters. A body
 * with no words outside its images gives way to the description.
 */
export function rssItemText(data: Record<string, unknown>): string {
  const description = typeof data.description === 'string' ? data.description : ''
  if (typeof data.markdown !== 'string' || !data.markdown) return description
  const { text, codes } = setCodeAside(data.markdown)
  if (description && !/[\p{L}\p{N}]/u.test(withoutLinkUrls(text, { keepImageAlt: false }))) {
    return description
  }
  const unescaped = withoutLinkUrls(text, { keepImageAlt: true }).replace(
    /\\([!-/:-@[-`{-~])/g,
    '$1',
  )
  return unescaped
    .split(CODE_MARK)
    .map((part, index) => (index % 2 === 1 ? codes[Number(part)] : part))
    .join('')
}

/**
 * Replaces code spans and fenced blocks with numbered marks: brackets and backslashes in code are
 * not links or escapes. Both kinds end at the next run of as many backticks as they start with.
 */
function setCodeAside(markdown: string): { text: string; codes: string[] } {
  const source = markdown.replaceAll(CODE_MARK, '')
  const runs = Array.from(source.matchAll(/`+/g), match => ({
    start: match.index,
    end: match.index + match[0].length,
  }))
  // Found in one pass from the end, so that the time stays linear.
  const closers: Array<number | undefined> = []
  const nextRunOfLength = new Map<number, number>()
  for (let index = runs.length - 1; index >= 0; index--) {
    const length = runs[index].end - runs[index].start
    closers[index] = nextRunOfLength.get(length)
    nextRunOfLength.set(length, index)
  }

  const codes: string[] = []
  let text = ''
  let position = 0
  for (let index = 0; index < runs.length; index++) {
    const closer = closers[index]
    if (closer === undefined || isEscaped(source, runs[index].start, position)) continue
    text += `${source.slice(position, runs[index].start)}${CODE_MARK}${codes.length}${CODE_MARK}`
    position = runs[closer].end
    codes.push(source.slice(runs[index].start, position))
    index = closer
  }
  return { text: text + source.slice(position), codes }
}

function isEscaped(source: string, index: number, from: number): boolean {
  let start = index
  while (start > from && source[start - 1] === '\\') start--
  return (index - start) % 2 === 1
}

// Escapes are matched first, so that no link starts at an escaped bracket. This also keeps the time
// linear: a feed can write any number of brackets.
const ESCAPE_OR_LINK_REGEX =
  /\\[^]|!?\[((?:\\[^]|[^\\[\]])*)\]\((?:<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))*)\)/g

function withoutLinkUrls(markdown: string, { keepImageAlt }: { keepImageAlt: boolean }): string {
  const strip = (text: string) =>
    text.replace(ESCAPE_OR_LINK_REGEX, (match, label?: string) => {
      if (label === undefined) return match
      return match.startsWith('!') && !keepImageAlt ? '' : label
    })
  // Twice, for links around images.
  return strip(strip(markdown))
}

export function hasVisibleRssText(value: string): boolean {
  return visibleRssText(value).length > 0
}

export function visibleRssText(value: string): string {
  let visible = ''
  for (const attrs of readFeedMarkup(value, 'img', text => {
    visible += text
  })) {
    visible += ` ${attrs.get('alt') ?? ''}`
  }
  return decodeHtmlEntities(visible)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
