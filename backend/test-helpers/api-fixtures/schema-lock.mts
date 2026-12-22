import { createHash } from 'node:crypto'
import {
  buildFixtureSchemaLock,
  responseSchemaFor as responseSchemaForFromTooling,
  type FixtureSchemaLock,
} from 'vouchington-tooling/api-fixtures'

import { apiFixtureCases } from './cases.mts'
import { backendResponseContracts } from './response-contracts.mts'
import type { BackendResponseContract } from './response-contract-types.mts'

export type ApiFixtureSchemaLock = FixtureSchemaLock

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

export function buildApiFixtureSchemaLock(
  backendContracts: Record<string, BackendResponseContract> = backendResponseContracts,
): ApiFixtureSchemaLock {
  return buildFixtureSchemaLock({
    cases: apiFixtureCases.map(fixtureCase => ({
      id: fixtureCase.id,
      responseSchemaKey: fixtureCase.responseSchemaKey,
      body: fixtureCase.body,
      backendResponseContractKey: fixtureCase.backendResponseContractKey,
    })),
    backendContracts: Object.fromEntries(
      Object.entries(backendContracts).map(([key, contract]) => [
        key,
        { hash: responseContractHash(contract.schema) },
      ]),
    ),
    discriminatorKeys: DISCRIMINATOR_KEYS,
    source: {
      kind: 'generated',
      generator: 'backend/test-helpers/api-fixtures/generate.mts',
      caseRoot: 'backend/test-helpers/api-fixtures',
    },
  })
}
