import { describe, expect, it } from 'vitest'
import { upsertTestHostnameId } from '@voucha/test-helpers/entities/email-domain-hostname'
import { insertTestUrl } from '@voucha/test-helpers/entities/urls'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { canonicalEntityIdsByType, requireEntityIds } from './index.mts'

describe('urls and hostnames', () => {
  async function insertUrl() {
    const hostname = `resolve-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname)
    const url = `https://${hostname}/page-${crypto.randomUUID().slice(0, 8)}`
    const id = await insertTestUrl({ url, hostnameId })
    return { id, url, hostname, hostnameId }
  }

  it('resolves several URLs and hostnames with one statement per type', async () => {
    const first = await insertUrl()
    const second = await insertUrl()
    let result: Array<string | null> = []
    const queries = await captureScopedTestQueries(async () => {
      result = await canonicalEntityIdsByType([
        { entityType: 'url', reference: first.url },
        { entityType: 'url_hostname', reference: first.hostname.toUpperCase() },
        { entityType: 'url', reference: `${second.url}#fragment` },
        { entityType: 'url_hostname', reference: second.hostname },
      ])
    })
    expect(result).toEqual([first.id, first.hostnameId, second.id, second.hostnameId])
    expect(queries.filter(query => query.text.includes('getUrlsByReferenceBatch'))).toHaveLength(1)
    expect(
      queries.filter(query => query.text.includes('getUrlHostnamesByReferenceBatch')),
    ).toHaveLength(1)
  })

  it('passes a url or hostname id through with no query', async () => {
    let result: Array<string | null> = []
    const queries = await captureScopedTestQueries(async () => {
      result = await canonicalEntityIdsByType([
        { entityType: 'url', reference: crypto.randomUUID() },
        { entityType: 'url_hostname', reference: crypto.randomUUID() },
      ])
    })
    expect(result.every(id => id !== null)).toBe(true)
    expect(queries.filter(query => query.text.includes('ReferenceBatch'))).toHaveLength(0)
  })

  it('answers 404 for a well-formed unknown value and 422 for a malformed one', async () => {
    await expect(
      requireEntityIds([
        { entityType: 'url', reference: `https://missing-${crypto.randomUUID()}.example.test/` },
      ]),
    ).rejects.toMatchObject({ status: 404, message: 'Url not found' })
    await expect(
      requireEntityIds([
        { entityType: 'url_hostname', reference: `missing-${crypto.randomUUID()}.example.test` },
      ]),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      requireEntityIds([{ entityType: 'url', reference: 'not a url' }]),
    ).rejects.toMatchObject({ status: 422 })
    await expect(
      requireEntityIds([{ entityType: 'url_hostname', reference: 'not a hostname!' }]),
    ).rejects.toMatchObject({ status: 422 })
  })
})
