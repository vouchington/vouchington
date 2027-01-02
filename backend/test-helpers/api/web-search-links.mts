import { deleteUrlRelationPage } from '../../services/hostname-blocking/delete-url-relation-page.mts'
import { beginTransaction } from '@data-stores/psql'
import { randomUUID } from 'node:crypto'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  createTestUser,
  followUser,
  insertTestUrl,
  insertTestUrlHostname,
} from '@voucha/test-helpers'
import type { PrivateUser } from '../../services/users/types.mts'
type Result = {
  url: { id: string }
  title: string | null
  vouches: { count: number; count_capped: boolean; viewer_vouch_url_id: string | null }
  endorsements: { signal: string; users: { id: string }[] }[]
}

const VOUCH = 'relation__user__vouch__url'

async function createLink(host = `link-${randomUUID()}.com`, canonicalUrlId?: string) {
  const hostnameId = await insertTestUrlHostname({ hostname: host, is_crawlable: true })
  const urlId = await insertTestUrl({
    url: `https://${host}/${randomUUID()}`,
    hostnameId,
    canonicalUrlId,
  })
  return { host, urlId, hostnameId }
}

async function search(viewer: PrivateUser | null, params: Record<string, string>) {
  const request = createRequest()
  if (viewer) await request.authenticateAs(viewer)
  const response = await request
    .get(`/api/v1/web-search?${new URLSearchParams(params).toString()}`)
    .expect(200)
  return response.body as {
    results: Result[]
    page_info: { has_next_page: boolean; end_cursor: string | null }
  }
}

const following = async (viewer: PrivateUser, params: Record<string, string> = {}) =>
  (await search(viewer, { scope: 'following', ...params })).results

async function createPair() {
  const [viewer, friend] = await Promise.all([createTestUser(), createTestUser()])
  await followUser(viewer, friend)
  return { viewer, friend }
}

const endorsementsOf = (results: Result[], urlId: string) =>
  results
    .find(result => result.url.id === urlId)
    ?.endorsements.map(({ signal, users }) => [signal, users.map(user => user.id)])
export { type Result, VOUCH, createLink, search, following, createPair, endorsementsOf }

export async function removeBlockedAddressVouches(id: string) {
  await using query = await beginTransaction()
  await deleteUrlRelationPage(query, VOUCH, [id], undefined, null, 10)
  await query.commit()
}
