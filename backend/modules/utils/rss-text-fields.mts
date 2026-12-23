import { readFeedMarkup } from './feed-markup.mts'
import { decodeHtmlEntities } from '@ts-shared/utils/html'
import { sanitizeRssContent } from '@jongleberry/vurst-prompt'

export function firstVisibleRssTextField(fields: unknown[]): string {
  for (const field of fields) {
    if (typeof field === 'string' && hasVisibleRssText(field)) return field
  }
  return ''
}

/** Return the first raw field with text left after classifier sanitization. */
export async function firstSanitizableRssTextField(fields: readonly unknown[]): Promise<string> {
  for (const field of fields) {
    if (typeof field !== 'string' || !field) continue
    // oxlint-disable-next-line no-await-in-loop -- later fields need no sanitization once one qualifies
    if ((await sanitizeRssContent(field)).trim()) return field
  }
  return ''
}

export function hasVisibleRssText(value: string): boolean {
  return visibleRssText(value).length > 0
}

export function visibleRssText(value: string): string {
  let visible = ''
  for (const attrs of readFeedMarkup(value, 'img', text => {
    visible += ` ${text}`
  })) {
    visible += ` ${attrs.get('alt') ?? ''}`
  }
  return decodeHtmlEntities(visible)
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}
