import { readFeedMarkup } from './feed-markup.mts'
import { decodeHtmlEntities } from '@ts-shared/utils/html'

/**
 * An item's body as text for search, language detection and models: no link or image URLs, and no
 * escapes. An escape would hide text such as `\[INST\]` from the prompt-injection filters.
 */
export function rssItemText(data: Record<string, unknown>): string {
  if (typeof data.markdown === 'string' && data.markdown) return markdownText(data.markdown)
  return typeof data.description === 'string' ? data.description : ''
}

// Escapes are matched first, so that no link starts at an escaped bracket. This also keeps the time
// linear: a feed can write any number of brackets.
const ESCAPE_OR_LINK_REGEX =
  /\\[^]|!?\[((?:\\[^]|[^\\[\]])*)\]\((?:<[^<>\n]*>|(?:[^()\s]|\([^()\s]*\))*)\)/g

function markdownText(markdown: string): string {
  // Twice, for links around images.
  return withoutLinkUrls(withoutLinkUrls(markdown)).replace(/\\([!-/:-@[-`{-~])/g, '$1')
}

function withoutLinkUrls(markdown: string): string {
  return markdown.replace(ESCAPE_OR_LINK_REGEX, (match, label?: string) => label ?? match)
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
