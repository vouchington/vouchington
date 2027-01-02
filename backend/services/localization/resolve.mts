import {
  LocalizationBoundError,
  DEFAULT_LOCALIZATION_BOUNDS,
  assertPublicLocalizationConsumer,
  etagMatches,
  localizationEtag,
  serializeLocalizationBatch,
  type LocalizationBatch,
  type LocalizationRequest,
} from '@vouchington/localization'
import { resolveLocalizationBatch, unknownExactSelectors } from '@vouchington/localization-compiler'
import { getLocalizationDatabase } from './database.mts'
import { queryValues } from './query.mts'
import { logger } from '@ts-shared/utils/logger'

/** How long a client may keep a batch that lacks copy for a selector it asked for. */
const INCOMPLETE_BATCH_TTL_SECONDS = 30

export function resolvePublicLocalizationBatch(request: LocalizationRequest): LocalizationBatch {
  assertPublicLocalizationConsumer(request.consumer)
  const database = getLocalizationDatabase()
  const unknownSelectors = unknownExactSelectors(database, request, {
    bounds: DEFAULT_LOCALIZATION_BOUNDS,
  })
  if (unknownSelectors.length === 0)
    return resolveLocalizationBatch(database, request, {
      bounds: DEFAULT_LOCALIZATION_BOUNDS,
    })
  // The web app and the backend deploy separately, so a newer page can ask for copy that this
  // catalog lacks. Send what there is, and let the client ask again soon. A label that is missing
  // from a selector this catalog does know is not reported: it stays blank until the client's copy
  // expires or the client restarts.
  logger.warn('Unknown localization selectors', {
    event: 'localization_selectors_unknown',
    consumer: request.consumer,
    revision: database.revision,
    unknown_selectors: unknownSelectors,
  })
  return resolveLocalizationBatch(database, request, {
    bounds: DEFAULT_LOCALIZATION_BOUNDS,
    ttlSeconds: INCOMPLETE_BATCH_TTL_SECONDS,
  })
}

export function localizationBatchPayload(request: LocalizationRequest): {
  etag: string
  revision: string
  body: string
} {
  const batch = resolvePublicLocalizationBatch(request)
  return {
    etag: localizationEtag(batch.revision),
    revision: batch.revision,
    get body() {
      return serializeLocalizationBatch(batch)
    },
  }
}

export function localizationGetResult(
  query: Readonly<Record<string, unknown>>,
  ifNoneMatch: string | undefined,
): {
  status: 200 | 304
  etag: string
  body?: string
} {
  const consumer = query.consumer
  if (typeof consumer !== 'string' || consumer.length === 0) {
    throw new TypeError('consumer is required')
  }
  const payload = localizationBatchPayload({
    consumer: assertPublicLocalizationConsumer(consumer),
    locales: queryValues(query.locales),
    selectors: queryValues(query.selectors),
  })
  const { etag } = payload
  if (etagMatches(ifNoneMatch, payload.revision)) {
    return { status: 304, etag }
  }
  return { status: 200, etag, body: payload.body }
}

export function isLocalizationClientError(error: unknown): error is Error {
  return (
    error instanceof TypeError ||
    error instanceof LocalizationBoundError ||
    (error instanceof Error && 'code' in error && error.code === 'LOCALIZATION_BOUNDS')
  )
}
