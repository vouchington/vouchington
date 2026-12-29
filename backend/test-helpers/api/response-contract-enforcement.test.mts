import { describe, expect, it } from 'vitest'
import type { RouteMatcher } from '../request-query-profile-route.mts'
import { responseContractRouteKey } from './declared-response-contracts.mts'
import {
  recordResponseContractViolation,
  takeResponseContractViolations,
} from './response-contract-enforcement.mts'
import { findUndeclaredFields, type ContractNode } from './response-contract-fields.mts'

const text = { type: 'string' }
const closed = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  additionalProperties: false,
})

const jsonSchema: ContractNode = {
  format: 'json-schema',
  definitions: { Owner: closed({ name: text }) },
  schema: closed({
    id: text,
    owner: { $ref: '#/components/schemas/Owner' },
    results: { type: 'array', items: { $ref: '#/components/schemas/Owner' } },
    sidecar: { type: 'object', additionalProperties: closed({ id: text }) },
    subject: { anyOf: [closed({ post: text }), closed({ topic: text }), { type: 'null' }] },
  }),
}

const property = (schema: unknown) => ({ schema, required: true })
const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties: Object.fromEntries(
    Object.entries(properties).map(([key, value]) => [key, property(value)]),
  ),
  additionalProperties: false,
})
const manifest: ContractNode = {
  format: 'manifest',
  definitions: { Owner: object({ name: text }) },
  schema: object({
    id: text,
    owner: { type: 'ref', name: 'Owner' },
    results: { type: 'array', items: { type: 'ref', name: 'Owner' } },
    sidecar: { type: 'object', properties: {}, additionalProperties: object({ id: text }) },
    subject: { type: 'union', variants: [object({ post: text }), object({ topic: text })] },
  }),
}

describe.each([jsonSchema, manifest])('undeclared reply fields in a $format contract', contract => {
  it('accepts a reply that holds only declared fields', () => {
    const reply = {
      id: 'a',
      owner: { name: 'b' },
      results: [{ name: 'c' }],
      sidecar: { anyKey: { id: 'd' } },
      subject: { topic: 'e' },
    }

    expect(findUndeclaredFields([contract], reply)).toEqual([])
  })

  it('reports top-level, nested, array, record and union variant fields by path', () => {
    const reply = {
      secret: 1,
      owner: { name: 'b', secret: 1 },
      results: [{ name: 'c' }, { secret: 1 }, { secret: 2 }],
      sidecar: { anyKey: { secret: 1 } },
      subject: { post: 'e', secret: 1 },
    }

    expect(findUndeclaredFields([contract], reply)).toEqual([
      '.owner.secret',
      '.results[].secret',
      '.secret',
      '.sidecar{*}.secret',
      '.subject.secret',
    ])
  })
})

describe('response contract enforcement', () => {
  const matcher: RouteMatcher = { matchRoute: () => ({ template: '/things/:idOrSlug' }) }
  const contracts = new Map([[responseContractRouteKey('GET', '/things/:id'), [jsonSchema]]])
  const request = { method: 'GET', url: 'http://localhost/things/1?expand=true' }
  const reply = (status: number, contentType = 'application/json; charset=utf-8') => ({
    status,
    headers: { 'content-type': contentType },
    body: { secret: 1 },
  })

  it('records the route and field paths of a successful JSON reply', () => {
    takeResponseContractViolations()

    recordResponseContractViolation(request, reply(200), matcher, contracts)

    expect(takeResponseContractViolations()).toEqual([
      'GET:/things/:idOrSlug (200) sent fields its response contract does not declare: .secret',
    ])
  })

  it('checks neither error replies, other media types nor routes without a contract', () => {
    takeResponseContractViolations()

    recordResponseContractViolation(request, reply(409), matcher, contracts)
    recordResponseContractViolation(request, reply(200, 'text/html'), matcher, contracts)
    recordResponseContractViolation({ ...request, method: 'PUT' }, reply(200), matcher, contracts)

    expect(takeResponseContractViolations()).toEqual([])
  })
})

describe('named fields on open objects', () => {
  it.each([true, {}, closed({ extra: text })])(
    'checks named children with additionalProperties %j',
    additionalProperties => {
      const schema = { ...closed({ owner: closed({ name: text }) }), additionalProperties }
      const reply = { owner: { name: 'a', extra: 'b' }, other: { extra: 'c' } }

      expect(findUndeclaredFields([{ ...jsonSchema, schema }], reply)).toEqual(['.owner.extra'])
    },
  )

  it('uses a named child before a record from another variant', () => {
    const record = { ...jsonSchema, schema: { type: 'object', additionalProperties: true } }

    expect(findUndeclaredFields([record, jsonSchema], { owner: { extra: 1 }, other: {} })).toEqual([
      '.owner.extra',
    ])
  })
})

describe('overlapping response contracts', () => {
  const unknown = { type: 'unknown' }
  const open = { ...object({}), additionalProperties: unknown }
  const loose = {
    ...manifest,
    schema: object({
      owner: { ...open, properties: { label: property(text) } },
      sidecar: open,
      results: { type: 'array', items: unknown },
      subject: { type: 'union', variants: [unknown, object({ user: text })] },
    }),
  }

  it.each([
    [{ owner: { label: 'a', name: 'b', extra: 1 } }, '.owner.extra'],
    [{ sidecar: { key: { id: 'a', extra: 1 } } }, '.sidecar{*}.extra'],
    [{ results: [{ name: 'a', extra: 1 }] }, '.results[].extra'],
    [{ subject: { user: 'a', topic: 'b', extra: 1 } }, '.subject.extra'],
  ] as const)('checks %j against both sets of named fields', (value, path) => {
    expect(findUndeclaredFields([loose, jsonSchema], value)).toEqual([path])
  })

  it('keeps manifest-only and jointly open fields open', () => {
    const json = {
      ...jsonSchema,
      schema: closed({ owner: { type: 'object', additionalProperties: true } }),
    }
    const value = { owner: { extra: 1 }, sidecar: { key: { extra: 1 } } }
    expect(findUndeclaredFields([loose], value)).toEqual([])
    expect(findUndeclaredFields([json, loose], value)).toEqual([])
  })

  it('keeps typed variants of a manifest record alongside the JSON record', () => {
    const entry = { type: 'union', variants: [unknown, object({ label: text })] }
    const schema = object({ sidecar: { ...open, additionalProperties: entry } })
    const value = { sidecar: { key: { id: 'a', label: 'b', extra: 1 } } }
    expect(findUndeclaredFields([jsonSchema, { ...manifest, schema }], value)).toEqual([
      '.sidecar{*}.extra',
    ])
  })
})
