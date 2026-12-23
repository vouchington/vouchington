import { readFeedMarkup } from '@modules/utils/feed-markup'
import { decodeHtmlEntities } from '@ts-shared/utils/html'

export type OpmlOutline = {
  text: string
  xmlUrl: string
  htmlUrl: string | null
}

export function* parseOpmlOutlines(opmlText: string): Generator<OpmlOutline> {
  for (const attrs of readFeedMarkup(opmlText, 'outline')) {
    const xmlUrl = attrs.get('xmlurl')
    if (!xmlUrl) continue
    const htmlUrl = attrs.get('htmlurl')
    yield {
      text: decodeHtmlEntities(attrs.get('text') || attrs.get('title') || ''),
      xmlUrl: decodeHtmlEntities(xmlUrl),
      htmlUrl: htmlUrl ? decodeHtmlEntities(htmlUrl) : null,
    }
  }
}
