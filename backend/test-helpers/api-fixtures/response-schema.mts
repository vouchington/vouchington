import { createHash } from 'node:crypto'
import {
  buildFixtureSchemaLock,
  responseSchemaFor as responseSchemaForFromTooling,
} from 'vouchington-tooling/api-fixtures'

import { apiFixtureCases } from './cases.mts'
import type { BackendResponseContract } from './response-contract-types.mts'
import type { ResolvedApiFixtureCase } from './types.mts'

const DISCRIMINATOR_KEYS = new Set([
  '__entity_type',
  'entity_type',
  'feed_type',
  'post_type',
  'topic_type',
  'type',
])

export function responseSchemaFor(id: string, key: string | undefined, body: unknown) {
  return responseSchemaForFromTooling(id, key, body, DISCRIMINATOR_KEYS)
}

// SHA-256 of the schema alone as compact JSON with recursively sorted object keys.
export function responseContractHash(schema: BackendResponseContract['schema']): string {
  const json = JSON.stringify(schema, (_key, value: unknown) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return value
    return Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => (a < b ? -1 : 1)))
  })
  return createHash('sha256').update(json).digest('hex')
}

/** Fixtures that share a schema key must have the same body shape: the builder throws if not. */
export function assertOneShapePerSchemaKey(
  fixtureCases: readonly ResolvedApiFixtureCase[] = apiFixtureCases,
): void {
  buildFixtureSchemaLock({
    cases: fixtureCases,
    backendContracts: {},
    discriminatorKeys: DISCRIMINATOR_KEYS,
    source: {
      kind: 'generated',
      generator: 'backend/test-helpers/api-fixtures/generate.mts',
      caseRoot: 'backend/test-helpers/api-fixtures',
    },
  })
}
