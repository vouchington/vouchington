import type { QueryOptions } from '@data-stores/psql/types'
import { getUrlEmbedsByUrlIds } from './get-url-embeds.mts'
import type { UrlEmbed, UrlEmbedAccess } from './url-embed-types.mts'

export type { UrlEmbed }
export { getUrlEmbedsByUrlIds }

export async function getUrlEmbedByUrlId(
  urlId: string,
  options: QueryOptions = {},
  access: UrlEmbedAccess = 'public',
): Promise<UrlEmbed | null> {
  const [embed] = Object.values(await getUrlEmbedsByUrlIds([urlId], options, access))
  return embed ?? null
}
