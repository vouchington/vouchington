import { sanitizePromptInjection, wrapExternalContent } from '@jongleberry/vurst-prompt'

type NameType = 'topic_name' | 'topic_alias' | 'rss_feed_title'

/** A name somebody outside Voucha chose, marked so a model reads it as data. */
export async function markExternalName(
  name: string,
  contentType: NameType = 'topic_name',
): Promise<string> {
  return wrapExternalContent(await sanitizePromptInjection(name), {
    source: 'api_response',
    contentType,
  })
}
