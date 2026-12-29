import { describe, expect, it } from 'vitest'
import { declaredResponseContracts } from './declared-response-contracts.mts'
import { findUndeclaredFields, shapesOf, type ContractNode } from './response-contract-fields.mts'

const routes = [
  'communities',
  'communities/:/applications',
  'communities/:/applications/:',
  'communities/:/invites',
  'communities/:/list-items/domains',
  'communities/:/list-items/posts',
  'communities/:/list-items/rss-feeds',
  'communities/:/list-items/topics',
  'communities/:/list-items/urls',
  'communities/:/members',
  'communities/:/posts',
  'communities/:/posts/pending',
  'communities/:/news',
  'feeds/posts/:',
  'feeds/rss_feed_items/:',
  'posts/:/ancestors',
  'posts/:/descendants',
  'rss-feed-items',
  'rss-feed-items/:',
  'rss-feeds/recommended',
  'entity-relations/:/:/:/:',
  'localization',
  'recommended-topics',
  'topics',
  'topics/:',
  'topics/compare',
  'trending-topics',
]

type Probe = { path: string; value: unknown }

// Follow each branch separately so a recursive reference cannot hide a sibling use.
function* probes(node: ContractNode, path = '', ancestors = new Set<unknown>()): Generator<Probe> {
  if (ancestors.has(node.schema)) return
  const seen = new Set(ancestors).add(node.schema)
  for (const shape of shapesOf(node, new Set())) {
    if (shape.kind === 'array') {
      for (const item of shape.items) {
        for (const probe of probes(item, `${path}[]`, seen)) {
          yield { path: probe.path, value: [probe.value] }
        }
      }
    }
    if (shape.kind !== 'object') continue
    if (!shape.extra.length) {
      yield { path: `${path}.unexpected`, value: { unexpected: true } }
    }
    for (const [key, child] of Object.entries(shape.properties)) {
      for (const probe of probes(child, `${path}.${key}`, seen)) {
        yield { path: probe.path, value: { [key]: probe.value } }
      }
    }
    for (const child of shape.extra) {
      for (const probe of probes(child, `${path}{*}`, seen)) {
        yield { path: probe.path, value: { example: probe.value } }
      }
    }
  }
}

describe('nested GET response fields', () => {
  it.each(routes)('checks every closed object in %s', route => {
    const nodes = declaredResponseContracts().get(`GET:/api/v1/${route}`) ?? []
    const json = nodes.filter(node => node.format === 'json-schema')
    expect(json.length).toBeGreaterThan(0)
    let checked = 0
    const missed = new Set<string>()
    for (const node of json) {
      for (const { path, value } of probes(node)) {
        checked++
        if (!findUndeclaredFields(nodes, value).includes(path)) missed.add(path)
      }
    }
    expect(checked).toBeGreaterThan(route === 'localization' ? 0 : 1)
    expect([...missed]).toEqual([])
  })
})

// Route shape => why arbitrary top-level keys are part of the public protocol.
const openGetResponses: ReadonlyMap<string, string> = new Map()

describe('GET success contracts', () => {
  it('only explicitly justified GET replies accept arbitrary top-level fields', () => {
    const open = [...declaredResponseContracts()]
      .filter(
        ([key, nodes]) =>
          key.startsWith('GET:') &&
          nodes.some(
            node => findUndeclaredFields([node], { __undeclared_probe__: null }).length === 0,
          ),
      )
      .map(([key]) => key)
    for (const reason of openGetResponses.values()) expect(reason.trim()).not.toBe('')
    expect(open.toSorted()).toEqual([...openGetResponses.keys()].toSorted())
  })
})
