import { describe, expect, it } from 'vitest'
import { insertTestUrlHostname } from '@voucha/test-helpers'
import { upsertTestHostnameId } from '@voucha/test-helpers/entities/email-domain-hostname'
import { insertTestUrl } from '@voucha/test-helpers/entities/urls'
import { captureScopedTestQueries } from '@voucha/test-helpers/query-capture'
import { canonicalEntityIdsByType, requireEntityIds } from './index.mts'

async function resolveUrls(references: string[]) {
  const ids = await canonicalEntityIdsByType(
    references.map(reference => ({ entityType: 'url', reference })),
  )
  return ids.map(id => (id ? { id } : null))
}

async function resolveHostnames(references: string[]) {
  const ids = await canonicalEntityIdsByType(
    references.map(reference => ({ entityType: 'url_hostname', reference })),
  )
  return ids.map(id => (id ? { id } : null))
}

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
    // One URL statement. The URL type and the hostname type each read hostnames, and concurrent
    // reads may share one statement, so there are one or two and never one per reference.
    expect(queries.filter(query => query.text.includes('getCanonicalUrlsByAnyBatch'))).toHaveLength(
      1,
    )
    const hostnameStatements = queries.filter(query =>
      query.text.includes('getUrlHostnamesByAnyBatch'),
    )
    expect(hostnameStatements.length).toBeGreaterThanOrEqual(1)
    expect(hostnameStatements.length).toBeLessThanOrEqual(2)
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
    expect(queries).toHaveLength(0)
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

  it('resolves ids, names and unknown values together for a batch caller', async () => {
    const known = await insertUrl()
    const unknownId = crypto.randomUUID()

    expect(await resolveUrls([known.id, 'not a url', known.url, unknownId])).toEqual([
      { id: known.id },
      null,
      { id: known.id },
      { id: unknownId },
    ])
    expect(
      await resolveHostnames([known.hostnameId, 'not a hostname!', known.hostname, unknownId]),
    ).toEqual([{ id: known.hostnameId }, null, { id: known.hostnameId }, { id: unknownId }])
    expect(await resolveUrls(['not a url'])).toEqual([null])
    expect(await resolveHostnames(['not a hostname!'])).toEqual([null])
  })

  it('prefers the stored http row for an http reference and falls back to https', async () => {
    const httpOnly = await insertUrl()
    const httpUrl = httpOnly.url.replace('https://', 'http://')
    const httpOnlyId = await insertTestUrl({ url: httpUrl, hostnameId: httpOnly.hostnameId })
    const httpsOnly = await insertUrl()
    const both = await insertUrl()
    const bothHttpId = await insertTestUrl({
      url: both.url.replace('https://', 'http://'),
      hostnameId: both.hostnameId,
    })

    expect(
      await resolveUrls([
        httpUrl,
        httpsOnly.url.replace('https://', 'http://'),
        both.url.replace('https://', 'http://'),
        both.url,
      ]),
    ).toEqual([{ id: httpOnlyId }, { id: httpsOnly.id }, { id: bothHttpId }, { id: both.id }])
  })

  it('does not resolve a private or blocked hostname by name, only by id', async () => {
    const privateHostname = `private-${crypto.randomUUID().slice(0, 8)}.example.test`
    const privateId = await upsertTestHostnameId(privateHostname, {}, 'private_email')

    expect(await resolveHostnames([privateHostname, privateId])).toEqual([null, { id: privateId }])
    await expect(
      requireEntityIds([{ entityType: 'url_hostname', reference: privateHostname }]),
    ).rejects.toMatchObject({ status: 404 })
  })

  it('resolves an internationalized hostname, rejects ill-formed labels and names no IPv6 literal', async () => {
    const label = crypto.randomUUID().slice(0, 8)
    const unicodeHostname = `bücher-${label}.example.test`
    const hostnameId = await upsertTestHostnameId(unicodeHostname)

    expect(await resolveHostnames([unicodeHostname.toUpperCase()])).toEqual([{ id: hostnameId }])
    expect(await resolveHostnames([new URL(`https://${unicodeHostname}`).hostname])).toEqual([
      { id: hostnameId },
    ])
    const trailingDotId = await upsertTestHostnameId(`dot-${label}.example.test`)
    expect(await resolveHostnames([`dot-${label}.example.test.`])).toEqual([{ id: trailingDotId }])
    // An IPv6 literal is never a public hostname, so a name finds nothing for it.
    expect(await resolveHostnames(['[2606:4700:4700::1111]'])).toEqual([null])
    for (const reference of ['example..test', '-bad.example.test', 'bad-.example.test']) {
      await expect(
        requireEntityIds([{ entityType: 'url_hostname', reference }]),
      ).rejects.toMatchObject({ status: 422 })
    }
  })

  it('does not resolve a URL on a hidden hostname by text, only by id', async () => {
    const hostname = `hidden-${crypto.randomUUID().slice(0, 8)}.example.test`
    const hostnameId = await upsertTestHostnameId(hostname, {}, 'private_email')
    const url = `https://${hostname}/page`
    const id = await insertTestUrl({ url, hostnameId })

    expect(await resolveUrls([url, id])).toEqual([null, { id }])
  })

  it('answers 404, not 422, for a well-formed private IPv6 literal that names no row', async () => {
    await expect(
      requireEntityIds([{ entityType: 'url_hostname', reference: '[fd00::1]' }]),
    ).rejects.toMatchObject({ status: 404 })
    await expect(
      requireEntityIds([{ entityType: 'url_hostname', reference: '[fd00::zz]' }]),
    ).rejects.toMatchObject({ status: 422 })
  })

  it('hides a blocked hostname and its unblocked children from text lookups, not ids', async () => {
    const parent = `blocked-${crypto.randomUUID().slice(0, 8)}.example.test`
    const child = `child.${parent}`
    await insertTestUrlHostname({ hostname: parent, is_blocked: true })
    const childId = await insertTestUrlHostname({ hostname: child })
    const url = `https://${child}/page`
    const urlId = await insertTestUrl({ url, hostnameId: childId })

    expect(await resolveHostnames([parent, child, childId])).toEqual([null, null, { id: childId }])
    expect(await resolveUrls([url, urlId])).toEqual([null, { id: urlId }])
  })
})
