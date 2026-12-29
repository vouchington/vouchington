import { setAnonymousPublicCacheHeaders } from '../../cache-headers.mts'
import { clampAnonLimit, getPaginationLimits } from '@services/pagination'
import app from '../../app.mts'
import { attachTopicProvenance } from '@services/content-provenance'
import { streamJsonObject, type Context } from '@jongleberry/api-server'
import {
  searchUrlHostnames,
  currentUserCanFilterHostnameModeration,
  getTopUrlsByHostnameIds,
  stripHostnameElectionFields,
  toPublicViewHostname,
  upsertUrlHostnames,
} from '@services/urls-hostnames'
import { getTopUrlsByHostnameIdsCached } from '@services/entity-fetch/hostname-search-caches'
import { searchUrlHostnamesCached } from '@services/entity-fetch/search-url-hostnames'
import { parseHostnamesSearchParams, prepareHostnamesSearchParams } from '@services/search-params'
import {
  EMPTY_PAGE_INFO,
  getOptionalAuthAndRateLimit,
  requireAuthAndRateLimit,
  parseJsonBody,
  validateRequestContract,
} from '../../response-helpers.mts'
import { apiResponse } from '@vouchington/utils/api-response-contract'
import { apiQuery } from '../../api-query-contract.mts'
import { getHostnameElectionVotesByUser } from '@services/elections-votes/hostname'
import {
  getHostnameElectionByIdCachedBatch,
  getTopicByAnyCachedBatch,
} from '@services/entity-fetch'
import { indexById } from '@modules/utils'
import { ANON_MAX_LIMIT } from '@modules/search-utils'
import { isAdminUser } from '@services/users'
import { upsertAndBlockHostname } from '@services/hostname-blocking'
import { normalizeHostname } from '@ts-shared/utils/urls'

type UpsertHostnameBody = {
  hostname: string
  is_blocked?: boolean
}

// POST /api/v1/hostnames - Admin: upsert a hostname by string and optionally block it
app.route('/api/v1/hostnames').post(async (ctx: Context) => {
  const currentUser = await requireAuthAndRateLimit(ctx, isAdminUser, 'POST:/api/v1/hostnames')

  const body = await parseJsonBody<UpsertHostnameBody>(ctx)
  validateRequestContract(ctx, 'POST:/api/v1/hostnames', { body })
  const rawHostname = body.hostname.trim()
  ctx.assert(rawHostname, 422, 'hostname is required')

  const hostname = normalizeHostname(rawHostname)
  ctx.assert(hostname, 422, 'Invalid hostname')

  if (body.is_blocked === true) {
    const { id, result } = await upsertAndBlockHostname(currentUser.id, hostname)
    ctx.json(
      apiResponse('POST:/api/v1/hostnames#block', {
        id,
        hostname,
        ...result,
      }),
    )
    return
  }

  const hostnameMap = await upsertUrlHostnames(currentUser.id, [hostname])
  const id = hostnameMap.get(hostname)
  ctx.assert(id, 500, 'Failed to upsert hostname')

  ctx.json({ id, hostname })
})

app.route('/api/v1/hostnames').get(async ctx => {
  apiQuery('GET:/api/v1/hostnames', parseHostnamesSearchParams)
  const currentUser = await getOptionalAuthAndRateLimit(ctx, 'GET:/api/v1/hostnames')
  validateRequestContract(ctx, 'GET:/api/v1/hostnames', {
    query: prepareHostnamesSearchParams(ctx.query, getPaginationLimits(50)).validationQuery,
  })
  const { shouldReturnEmpty, ...searchOptions } = await parseHostnamesSearchParams(
    ctx.query,
    currentUser,
    getPaginationLimits(50),
  )
  if (!currentUser) {
    searchOptions.limit = clampAnonLimit(searchOptions.limit ?? ANON_MAX_LIMIT)
  }
  if (shouldReturnEmpty) {
    setAnonymousPublicCacheHeaders(ctx, currentUser)
    ctx.json({
      results: [],
      page_info: EMPTY_PAGE_INFO,
      hostnames: {},
      topics: {},
      hostname_elections: {},
      top_urls_by_hostname_id: {},
    })
    return
  }

  const { results: hostnames, page_info: hostnamesPageInfo } = currentUser
    ? await searchUrlHostnames({
        ...searchOptions,
        includePrivate: currentUserCanFilterHostnameModeration(currentUser),
      })
    : await searchUrlHostnamesCached(searchOptions)

  setAnonymousPublicCacheHeaders(ctx, currentUser)

  const canSeeModeration = currentUserCanFilterHostnameModeration(currentUser)
  const visibleHostnames = canSeeModeration
    ? hostnames.map(stripHostnameElectionFields)
    : hostnames.map(toPublicViewHostname)
  const topicIds = [
    ...new Set(
      visibleHostnames.flatMap(hostname => (hostname.topic_id ? [hostname.topic_id] : [])),
    ),
  ]
  const hostnameIds = visibleHostnames.map(hostname => hostname.id)
  const electionsPromise = getHostnameElectionByIdCachedBatch(hostnameIds).then(indexById)

  const electionVotes =
    currentUser && hostnameIds.length > 0
      ? getHostnameElectionVotesByUser(currentUser.id, hostnameIds).then(votes => {
          if (votes.length === 0) return undefined
          return Object.fromEntries(votes.map(vote => [vote.entity_id, vote]))
        })
      : undefined
  const output = {
    results: visibleHostnames.map(h => ({ __entity_type: 'hostname' as const, id: h.id })),
    page_info: hostnamesPageInfo,
    hostnames: indexById(visibleHostnames),
    topics: getTopicByAnyCachedBatch(topicIds)
      .then(topics => attachTopicProvenance(topics, currentUser))
      .then(indexById),
    hostname_elections: electionsPromise,
    top_urls_by_hostname_id: currentUser
      ? getTopUrlsByHostnameIds(hostnameIds)
      : getTopUrlsByHostnameIdsCached({ hostnameIds }),
    ...(electionVotes ? { election_votes: electionVotes } : {}),
  }

  ctx.setType('json')
  await ctx.pipeline(streamJsonObject(apiResponse('GET:/api/v1/hostnames', output)))
})
