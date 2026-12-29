import type { MicrosoftStoreIdKeyKind } from './store-id-key-claims.mts'
import { throwIfRateLimitedResponse } from '@modules/queue-errors'
import { getMembershipWorkLimit } from '@services/memberships/work-limits'
import { getExternalFetch } from '@modules/utils'
import type {
  MicrosoftStoreClient,
  MicrosoftStoreCollectionItem,
  MicrosoftStoreRecurrence,
} from './types.mts'
import { isInvalidStoreIdKeyResponse, MicrosoftStoreResponseError } from './response-error.mts'
import { getMicrosoftStoreServiceToken } from './service-token.mts'
import { MembershipProviderUnavailableError } from '../provider-unavailable.mts'

const COLLECTIONS_URL = 'https://collections.mp.microsoft.com/v9.0/collections/publisherQuery'
const RECURRENCES_URL = 'https://purchase.mp.microsoft.com/v8.0/b2b/recurrences/query'

/** Worker-only Microsoft Store client. Store ID keys stay in the request body, never a URL. */
export function createConfiguredMicrosoftStoreClient(): MicrosoftStoreClient {
  const config = getMicrosoftStoreServiceConfig()
  return {
    queryCollections(options) {
      return queryMicrosoftStoreCollections(config, options)
    },
    queryRecurrences(options) {
      return queryMicrosoftStoreRecurrences(config, options)
    },
  }
}

/** Whether this process holds the credentials that every Microsoft Store query needs. */
export function isMicrosoftStoreApiConfigured(): boolean {
  try {
    getMicrosoftStoreServiceConfig()
    return true
  } catch {
    // Reading the configuration fails only when a value is missing or malformed.
    return false
  }
}

type MicrosoftStoreServiceConfig = {
  tenantId: string
  clientId: string
  clientSecret: string
}

function getMicrosoftStoreServiceConfig(): MicrosoftStoreServiceConfig {
  return {
    tenantId: requiredEnv('MICROSOFT_STORE_TENANT_ID'),
    clientId: requiredEnv('MICROSOFT_STORE_CLIENT_ID'),
    clientSecret: requiredEnv('MICROSOFT_STORE_CLIENT_SECRET'),
  }
}

async function queryMicrosoftStoreCollections(
  config: MicrosoftStoreServiceConfig,
  options: Parameters<MicrosoftStoreClient['queryCollections']>[0],
): Promise<MicrosoftStoreCollectionItem[]> {
  return queryMicrosoftStorePages<MicrosoftStoreCollectionItem>(
    config,
    COLLECTIONS_URL,
    {
      maxPageSize: 200,
      excludeDuplicates: false,
      beneficiaries: [
        {
          identityType: 'b2b',
          identityValue: options.key,
          localTicketReference: options.publisherUserId,
        },
      ],
      productSkuIds: [
        options.skuId === null
          ? { productId: options.productId }
          : { productId: options.productId, skuId: options.skuId },
      ],
      validityType: 'All',
      ...(options.environment === 'test' ? { sbx: 'XDKS.1' } : {}),
    },
    'collections',
  )
}

async function queryMicrosoftStoreRecurrences(
  config: MicrosoftStoreServiceConfig,
  options: Parameters<MicrosoftStoreClient['queryRecurrences']>[0],
): Promise<MicrosoftStoreRecurrence[]> {
  return queryMicrosoftStorePages<MicrosoftStoreRecurrence>(
    config,
    RECURRENCES_URL,
    {
      b2bKey: options.key,
      ...(options.environment === 'test' ? { sbx: 'XDKS.1' } : {}),
    },
    'recurrences',
  )
}

async function queryMicrosoftStorePages<T>(
  config: MicrosoftStoreServiceConfig,
  url: string,
  body: Record<string, unknown>,
  queryName: string,
): Promise<T[]> {
  const MAX_QUERY_PAGES = getMembershipWorkLimit('microsoft_query_max_pages')
  const pages: T[][] = []
  const continuationTokens = new Set<string>()
  let continuationToken: string | null = null
  for (let page = 0; page < MAX_QUERY_PAGES; page++) {
    const requestBody = continuationToken === null ? body : { ...body, continuationToken }
    // eslint-disable-next-line no-await-in-loop -- each page requires the previous continuation token.
    const response = await microsoftFetch(config, url, requestBody)
    // eslint-disable-next-line no-await-in-loop -- each page response yields the next continuation token.
    const payload = await response.json()
    const parsed = parseMicrosoftStorePage(payload, queryName)
    pages.push(parsed.items as T[])
    if (parsed.continuationToken === null) return pages.flat()
    if (continuationTokens.has(parsed.continuationToken))
      throw new Error(`Microsoft Store ${queryName} continuation token repeated`)
    continuationTokens.add(parsed.continuationToken)
    continuationToken = parsed.continuationToken
  }
  throw new Error(`Microsoft Store ${queryName} query exceeded ${MAX_QUERY_PAGES} pages`)
}

async function microsoftFetch(
  config: MicrosoftStoreServiceConfig,
  url: string,
  body: Record<string, unknown>,
): Promise<Response> {
  const token = await getMicrosoftStoreServiceToken(config)
  return postStoreRequest(url, body, { authorization: `Bearer ${token}` })
}

export async function renewStoreKey(kind: MicrosoftStoreIdKeyKind, key: string) {
  const config = getMicrosoftStoreServiceConfig()
  const serviceTicket = await getMicrosoftStoreServiceToken(config)
  const url = `https://${kind}.mp.microsoft.com/v6.0/b2b/keys/renew`
  const response = await postStoreRequest(url, { serviceTicket, key }, {})
  const payload: unknown = await response.json().catch(() => null)
  if (!isRecord(payload) || typeof payload.key !== 'string')
    throw new Error('Malformed Microsoft Store renewal response')
  return { key: payload.key, clientId: config.clientId }
}

async function postStoreRequest(
  url: string,
  body: Record<string, unknown>,
  headers: Record<string, string>,
) {
  /* no-mistakes: integration=microsoft-store */
  const response = await getExternalFetch()(url, {
    method: 'POST',
    headers: { ...headers, 'content-type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  })
  throwIfRateLimitedResponse(response, url)
  if (!response.ok) {
    const payload = await response.json().catch(() => null)
    throw new MicrosoftStoreResponseError(
      response.status,
      isInvalidStoreIdKeyResponse(response.status, payload),
    )
  }
  return response
}

function parseMicrosoftStorePage(
  payload: unknown,
  queryName: string,
): { items: Record<string, unknown>[]; continuationToken: string | null } {
  if (!isRecord(payload) || !Array.isArray(payload.items) || !payload.items.every(isRecord))
    throw new Error(`Microsoft Store ${queryName} response is malformed`)
  if (payload.continuationToken === undefined)
    return { items: payload.items, continuationToken: null }
  if (typeof payload.continuationToken !== 'string' || !payload.continuationToken.trim())
    throw new Error(`Microsoft Store ${queryName} response is malformed`)
  return { items: payload.items, continuationToken: payload.continuationToken }
}
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}
function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value)
    throw new MembershipProviderUnavailableError(
      `${name} is required for Microsoft Store membership verification`,
    )
  return value
}
