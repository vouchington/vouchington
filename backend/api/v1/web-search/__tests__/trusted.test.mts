import { randomUUID } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { webSearchConfig } from '@services/web-search/config'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { setUrlHostnameVotes } from '@voucha/test-helpers/entities/url-hostnames/votes'
import {
  createTestUser,
  insertEntityRelation,
  suspendTestUser,
  updateTestEntityRelationCreatedAt,
} from '@voucha/test-helpers'
import { VOUCH, createLink, search } from '@voucha/test-helpers/api/web-search-links'

describe('Most trusted', () => {
  it('bounds discovery before filtering but scores matches with older vouches too', async () => {
    const host = `bounded-${randomUUID()}.com`
    const viewer = await createTestUser()
    const missed = await createLink(host)
    const scored = await createLink(`scored.${host}`)
    const newest = await createLink(`new.${host}`)
    const unrelated = await createLink()
    await insertEntityRelation(VOUCH, viewer.id, missed.urlId)
    await insertEntityRelation(VOUCH, viewer.id, scored.urlId)
    const yesterday = new Date(Date.now() - 86400000)
    await updateTestEntityRelationCreatedAt(VOUCH, viewer.id, scored.urlId, yesterday)
    await insertEntityRelation(VOUCH, viewer.id, unrelated.urlId)
    await webSearchConfig.waitForInitialization()
    const restore = overrideDynamicConfigFieldsForTest(webSearchConfig, {
      chunk_cap: 2,
      vouch_scan_cap: 1,
    })
    try {
      const page = await search(viewer, { query: `site:${host}`, sort: 'trusted' })
      expect(page.results.map(row => row.url.id)).toEqual([scored.urlId, newest.urlId])
    } finally {
      restore()
    }
  })

  it('counts each active person once across aliases and returns each matching address once', async () => {
    const host = `aliases-${randomUUID()}.com`
    const viewer = await createTestUser()
    const suspended = await createTestUser()
    const page = await createLink(host)
    const alias = await createLink(`alias.${host}`, page.urlId)
    const higher = await createLink(`higher.${host}`)
    const lower = await createLink(`lower.${host}`)
    await setUrlHostnameVotes(higher.hostnameId, 3, 0)
    await insertEntityRelation(VOUCH, viewer.id, page.urlId)
    await insertEntityRelation(VOUCH, viewer.id, alias.urlId)
    await insertEntityRelation(VOUCH, suspended.id, alias.urlId)
    await suspendTestUser(suspended.id)
    const result = await search(viewer, { query: `site:${host}`, sort: 'trusted' })
    expect(result.results.map(row => row.url.id)).toEqual([
      higher.urlId,
      alias.urlId,
      page.urlId,
      lower.urlId,
    ])
  })
})
