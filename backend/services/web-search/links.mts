import { crawlDescriptionSql } from '@modules/feed-query-builders/crawl-description'
import { read } from '@data-stores/psql'
import { getMinUUIDv7ForParentHistory } from '@modules/utils'
import { createSearchCache } from '@services/entity-cache/search-cache'
import { getUrlsByIdCachedBatch } from '@services/entity-fetch/get'
import { getPublicUsersByAnyBatch } from '@services/users/get-public-batch'
import type { BasicUser, PublicUser } from '@services/users/types'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import { findCommunityLinks, type CommunityLinkPage, type CommunityLinkRow } from './community.mts'
import { searchWeb, searchWebCached } from './search.mts'
import {
  LINK_SIGNALS,
  type LinkEndorsement,
  type LinkSearchResponse,
  type UrlVouchSummary,
  type WebSearchOptions,
  type WebSearchResponse,
  type WebSearchScope,
} from './types.mts'
import { getUrlVouchSummaries } from './url-vouches.mts'

const MAX_NAMED_USERS = 5
const NO_VOUCHES: UrlVouchSummary = { count: 0, count_capped: false, viewer_vouch_url_id: null }

const findCommunityLinksCached = createSearchCache(
  'web_search_community_anon',
  (options: WebSearchOptions) => findCommunityLinks(null, 'community', options),
)

const getAnonymousLinkDetailsCached = createSearchCache(
  'web_search_details_anon',
  ({ urlIds }: { urlIds: string[] }) => loadLinkDetails(null, urlIds),
)

export async function randomLink(
  currentUser: BasicUser | null,
  scope: 'community' | 'following',
  query: string,
  previous: string | null,
) {
  assert(scope === 'community' || currentUser, 401, 'Unauthorized')
  const page = await findCommunityLinks(currentUser, scope, { query, limit: 1 }, { previous })
  return (await withCommunityDetails(currentUser, page)).results[0] ?? null
}

/** Searches crawled pages, or links endorsed by members or by people the viewer follows. */
export async function searchLinks(
  currentUser: BasicUser | null,
  scope: WebSearchScope,
  options: WebSearchOptions,
): Promise<LinkSearchResponse> {
  if (scope === 'web') {
    return withWebDetails(
      currentUser,
      await (currentUser ? searchWeb(options) : searchWebCached(options)),
    )
  }
  assert(scope === 'community' || currentUser, 401, 'Sign in to see links from people you follow')
  return withCommunityDetails(
    currentUser,
    await (currentUser
      ? findCommunityLinks(currentUser, scope, options)
      : findCommunityLinksCached(options)),
  )
}

async function withWebDetails(
  currentUser: BasicUser | null,
  { results, page_info }: WebSearchResponse,
): Promise<LinkSearchResponse> {
  const details = await getLinkDetails(
    currentUser,
    results.map(result => result.url.id),
  )
  return {
    results: results.map(result => ({
      ...result,
      ...(details.pages[result.url.id] ?? { title: null, description: null }),
      vouches: details.vouches[result.url.id] ?? NO_VOUCHES,
      endorsements: [],
    })),
    page_info,
  }
}

async function withCommunityDetails(
  currentUser: BasicUser | null,
  { rows, page_info }: CommunityLinkPage,
): Promise<LinkSearchResponse> {
  const urlIds = rows.map(row => row.url_id)
  const userIds = [
    ...new Set(rows.flatMap(row => row.signals.flatMap(signal => signal.user_id ?? []))),
  ]
  const [urls, details, users] = await Promise.all([
    getUrlsByIdCachedBatch(urlIds),
    getLinkDetails(currentUser, urlIds),
    getPublicUsersByAnyBatch(userIds),
  ])
  const usersById = new Map(userIds.map((id, index) => [id, users[index] ?? null] as const))
  return {
    results: rows.flatMap((row, index) => {
      const url = urls[index]
      if (!url || url.hostname.is_blocked) return []
      return [
        {
          url,
          ...(details.pages[row.url_id] ?? { title: null, description: null }),
          snippet: null,
          match_type: null,
          vouches: details.vouches[row.url_id] ?? NO_VOUCHES,
          endorsements: toEndorsements(row.signals, usersById),
        },
      ]
    }),
    page_info,
  }
}

function toEndorsements(
  signals: CommunityLinkRow['signals'],
  usersById: ReadonlyMap<string, PublicUser | null>,
): LinkEndorsement[] {
  return LINK_SIGNALS.flatMap(signal => {
    const matching = signals.filter(entry => entry.signal === signal)
    if (matching.length === 0) return []
    const users = matching.flatMap(entry => (entry.user_id && usersById.get(entry.user_id)) || [])
    return [{ signal, users: users.slice(0, MAX_NAMED_USERS) }]
  })
}

type LinkDetails = {
  pages: Record<string, PageMetadata>
  vouches: Record<string, UrlVouchSummary>
}

function getLinkDetails(currentUser: BasicUser | null, urlIds: string[]): Promise<LinkDetails> {
  return currentUser
    ? loadLinkDetails(currentUser.id, urlIds)
    : getAnonymousLinkDetailsCached({ urlIds })
}

async function loadLinkDetails(
  currentUserId: string | null,
  urlIds: string[],
): Promise<LinkDetails> {
  const [pages, vouches] = await Promise.all([
    getPageTitles(urlIds),
    getUrlVouchSummaries(currentUserId, urlIds),
  ])
  return { pages, vouches: Object.fromEntries(vouches) }
}

type PageMetadata = { title: string | null; description: string | null }

export async function getPageTitles(
  urlIds: readonly string[],
): Promise<Record<string, PageMetadata>> {
  const [oldestUrlId] = urlIds.toSorted()
  if (!oldestUrlId) return {}
  // A page is crawled after its address is stored, so the oldest address bounds the partitions read.
  const { rows } = await read<PageMetadata & { url_id: string }>(
    sql`/* getLinkPageTitles */
    SELECT requested.id AS url_id, latest.title, latest.description
    FROM unnest(${urlIds}::uuid[]) AS requested(id)
    CROSS JOIN LATERAL (
      SELECT c.title, LEFT(`.append(crawlDescriptionSql()).append(sql`, 500) AS description
      FROM crawls c
      WHERE c.url_id = requested.id
        AND c.id >= ${getMinUUIDv7ForParentHistory(oldestUrlId)}::uuid
        AND c.response_status_code = 200
        AND c.network_error IS NULL
      ORDER BY c.id DESC
      LIMIT 1
    ) latest`),
  )
  return Object.fromEntries(rows.map(({ url_id, ...page }) => [url_id, page]))
}
