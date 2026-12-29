import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  declaredResponseContracts,
  responseContractRouteKey,
} from '../api/declared-response-contracts.mts'
import { findUndeclaredFields } from '../api/response-contract-fields.mts'

import { fromCaseFile } from './resolve-case-file.mts'
import type { BackendResponseContract } from './response-contract-types.mts'
import { assertOneShapePerSchemaKey, responseContractHash } from './response-schema.mts'
import type { ApiFixtureCase, ApiFixtureManifest } from './types.mts'
import { buildApiFixtureManifest } from './write.mts'

const manifest = JSON.parse(
  readFileSync(new URL('../../../api-fixtures/v1/manifest.json', import.meta.url), 'utf8'),
) as ApiFixtureManifest

describe('fixture validation with explicit response contracts', () => {
  it('stores only declared fields in contracted success responses', () => {
    const contracts = declaredResponseContracts()
    const violations = manifest.fixtures.flatMap(({ status, method, route, bodyFile }) => {
      if (status < 200 || status >= 300) return []
      const nodes = contracts.get(responseContractRouteKey(method, route.routeTemplate))
      if (!nodes) return []
      const file = new URL(`../../../api-fixtures/v1/${bodyFile}`, import.meta.url)
      const paths = findUndeclaredFields(nodes, JSON.parse(readFileSync(file, 'utf8')))
      return paths.length ? [`${bodyFile}: ${paths.join(', ')}`] : []
    })
    expect(violations).toEqual([])
  })

  it('changes the hash when a property becomes required', () => {
    const name = { required: false, schema: { type: 'string' } as const }
    const schema = {
      definitions: {},
      root: { type: 'object', properties: { name }, additionalProperties: false },
    } as const
    const optional = responseContractHash(schema)
    name.required = true
    expect(responseContractHash(schema)).not.toBe(optional)
  })

  it('replaces stale checked-in hashes in the manifest', () => {
    const contracts = manifest.backendResponseContracts
    const [key, contract] = Object.entries(contracts)[0]!
    const stale = { ...contracts, [key]: { ...contract, hash: 'stale' } }
    expect(buildApiFixtureManifest(stale).backendResponseContracts[key]!.hash).toBe(contract.hash)
  })

  it('rejects two fixtures that share a schema key but not a shape', () => {
    const shared: ApiFixtureCase = {
      id: 'synthetic.one',
      responseSchemaKey: 'synthetic.shared',
      method: 'GET',
      path: '/synthetic',
      route: { routeTemplate: '/synthetic' },
      auth: 'none',
      status: 200,
      body: { name: 'one' },
      consumers: ['web'],
      migratedFrom: [],
    }
    const other = { ...shared, id: 'synthetic.two', body: { count: 2 } }
    const cases = fromCaseFile('synthetic-case.mts', [shared, other])
    expect(() => assertOneShapePerSchemaKey(cases)).toThrow(
      'Fixture response schema key "synthetic.shared" maps to multiple shapes.',
    )
  })

  it('preserves pending fixture adoption metadata in serialized manifests', () => {
    const original: ApiFixtureCase = {
      id: 'synthetic.pending',
      method: 'GET',
      path: '/synthetic',
      route: { routeTemplate: '/synthetic' },
      auth: 'none',
      status: 200,
      body: {},
      consumers: ['swift-core'],
      migratedFrom: [],
    }
    const contract: BackendResponseContract = {
      source: 'test',
      method: 'GET',
      routeTemplate: '/synthetic',
      hash: 'synthetic',
      schema: {
        root: { type: 'object', properties: {}, additionalProperties: false },
        definitions: {},
      },
    }
    const contracts = { 'GET:/synthetic': contract }
    const [pending] = fromCaseFile('synthetic-case.mts', [{ ...original, pending: true }])
    const serialized = JSON.parse(JSON.stringify(buildApiFixtureManifest(contracts, [pending!])))
    expect(serialized.fixtures[0]).toMatchObject({ id: original.id, pending: true })
    const ordinary = buildApiFixtureManifest(
      contracts,
      fromCaseFile('synthetic-case.mts', [original]),
    )
    expect(ordinary.fixtures[0]).not.toHaveProperty('pending')
  })

  it('uses checked-in contracts without compiler discovery', () => {
    expect(buildApiFixtureManifest()).toEqual(manifest)
  })
  it('keeps fixture operations and explicit binary contracts in the canonical manifest', () => {
    const contracts = manifest.backendResponseContracts
    const extra = Object.values(contracts)[0]!
    expect(buildApiFixtureManifest({ ...contracts, 'GET:/not-a-fixture': extra })).toEqual(manifest)
  })

  it('still rejects a missing fixture response contract', () => {
    const contracts = Object.fromEntries(Object.entries(manifest.backendResponseContracts).slice(1))
    expect(() => buildApiFixtureManifest(contracts)).toThrow(/Fixture contract validation failed/)
  })

  it('retains fixture parameter spellings when explicit contract routes use another spelling', () => {
    const contracts = Object.fromEntries(
      Object.entries(manifest.backendResponseContracts).map(([key, contract]) => [
        key.replace(':communitySlug', ':communityIdOrSlug'),
        contract,
      ]),
    )
    expect(buildApiFixtureManifest(contracts)).toEqual(manifest)
  })

  it('does not substitute another response variant for a missing fixture variant', () => {
    const all = manifest.backendResponseContracts
    const key = Object.keys(all).find(candidate => candidate.includes('#'))!
    const contracts = Object.fromEntries(Object.entries(all).filter(([name]) => name !== key))
    contracts[`${key.slice(0, key.indexOf('#'))}#not-the-requested-variant`] = all[key]!
    expect(() => buildApiFixtureManifest(contracts)).toThrow(/Fixture contract validation failed/)
  })

  it('rejects ambiguous explicit contract route spellings', () => {
    const key = 'GET:/api/v1/communities/:communitySlug'
    expect(() =>
      buildApiFixtureManifest({
        ...manifest.backendResponseContracts,
        'GET:/api/v1/communities/:communityIdOrSlug': manifest.backendResponseContracts[key]!,
      }),
    ).toThrow(/Ambiguous response contract route shape/)
  })
})
