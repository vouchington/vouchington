import type { TransactionQuery } from '@data-stores/psql/types'
import { normalizeUrlForUrlTable } from '@modules/utils/urls'
import { assessUrls } from '@services/urls/upsert'
import { persistAssessedUrls } from '@services/urls/upsert-persist'
import assert from 'http-assert'
import type { LandingPageItemInput } from './types.mts'

export async function assessLandingPageLinks(items: LandingPageItemInput[]) {
  const inputs = items.flatMap(item => (item.type === 'link' ? [item.url.trim()] : []))
  return { inputs, assessed: await assessUrls(inputs) }
}

export async function registerLandingPageLinkUrls(
  userId: string,
  { inputs, assessed }: Awaited<ReturnType<typeof assessLandingPageLinks>>,
  query: TransactionQuery,
) {
  const records = await persistAssessedUrls(userId, assessed, { query, client: query.client })
  const idsByUrl = new Map(records.map(url => [url.url, url.id]))
  const idsByInput = new Map<string, string>()
  for (const input of inputs) {
    const id = idsByUrl.get(normalizeUrlForUrlTable(input).toString())
    assert(id, 422, 'Link must have a public hostname')
    idsByInput.set(input, id)
  }
  return { records, idsByInput }
}
