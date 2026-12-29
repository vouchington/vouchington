import { randomBytes } from 'node:crypto'
import { beforeAll, describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  insertTestCrawl,
  insertTestCrawlChunksBulk,
  insertTestLocalFollow,
  upsertHostnameVote,
} from '@voucha/test-helpers'
import { addUrl } from '@services/urls'
import { upsertUrlHostnames } from '@services/urls-hostnames/upsert'

const PUBLIC_KEYS = ['__entity_type', 'hostname', 'id', 'topic_id']

describe('website record fields in lookup replies', () => {
  const member = createRequest()
  const token = crypto.randomUUID().replaceAll('-', '')
  const domain = `lookup-${token}.example.com`
  let hostnameId: string
  let urlId: string

  beforeAll(async () => {
    const [user, friend] = await Promise.all([createTestUser(), createTestUser()])
    await member.authenticateAs(user)
    hostnameId = (await upsertUrlHostnames(user.id, [domain])).get(domain)!
    urlId = (await addUrl(null, `https://${domain}/page`, { content_type: 'text/html' }))!.id
    await insertTestLocalFollow(user.id, friend.id)
    await upsertHostnameVote(hostnameId, friend.id, 1)
    const markdown = `Searchable ${token} text`
    const { id: crawlId } = await insertTestCrawl({ urlId, statusCode: 200, markdown })
    const contentSha256 = randomBytes(32).toString('hex')
    await insertTestCrawlChunksBulk([{ urlId, crawlId, orderIndex: 0, markdown, contentSha256 }])
  })

  const lookups: Array<[string, () => string, (body: any) => object]> = [
    ['the URL list', () => `/api/v1/urls?hostnameId=${hostnameId}`, b => b.results[0].hostname],
    ['a URL', () => `/api/v1/urls/${urlId}`, b => b.url.hostname],
    ['the domain list', () => `/api/v1/hostnames?query=${domain}`, b => b.hostnames[hostnameId]],
    ['a domain page', () => `/api/v1/hostnames/${hostnameId}`, b => b.hostname],
    [
      'the domain comparison',
      () => `/api/v1/hostnames/compare?ids=${hostnameId}`,
      b => b.hostnames[hostnameId],
    ],
    ['trusted domains', () => '/api/v1/hostnames/social', b => b.hostnames[hostnameId]],
    ['web search', () => `/api/v1/web-search?query=${token}`, b => b.results[0].url.hostname],
  ]

  it.each(lookups)('returns the public fields to a member from %s', async (_name, path, read) => {
    const response = await member.get(path()).expect(200)
    expect(Object.keys(read(response.body)).toSorted()).toEqual(PUBLIC_KEYS)
  })
})
