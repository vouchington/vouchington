import { beforeAll, describe, expect, it, onTestFinished } from 'vitest'
import { paginationConfig } from '@services/pagination/config'
import type { PrivateUser } from '@services/users/types'
import { createTestUser } from '@voucha/test-helpers'
import { createRequest } from '@voucha/test-helpers/api/server'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { insertTestList, insertTestListRssFeedItem } from '@voucha/test-helpers/entities/lists'
import { createTestStoryMembers } from '@voucha/test-helpers/entities/story-member-pages'

describe('anonymous page limits', () => {
  let viewer: PrivateUser
  beforeAll(async () => {
    viewer = await createTestUser()
  })

  it.each(['story members', 'list items'] as const)(
    'applies the anonymous page cap to %s without losing the continuation',
    async collection => {
      const { story, itemIds } = await createTestStoryMembers(2)
      let url = `/api/v1/stories/${story.id}`
      if (collection === 'list items') {
        const list = await insertTestList({
          ownerUserId: viewer.id,
          name: 'Episodes',
          visibility: 'public',
        })
        for (const rssFeedItemId of itemIds) {
          await insertTestListRssFeedItem({ listId: list.id, rssFeedItemId })
        }
        url = `/api/v1/lists/${list.id}/items`
      }
      const field = collection === 'story members' ? 'item_ids' : 'results'
      onTestFinished(
        overrideDynamicConfigFieldsForTest(paginationConfig, { anonymous_max_limit: 1 }),
      )
      const member = createRequest()
      await member.authenticateAs(viewer)
      const full = await member.get(url).query({ limit: '2' }).expect(200)
      expect(full.body[field]).toHaveLength(2)

      const guest = createRequest()
      const first = await guest.get(url).query({ limit: '2' }).expect(200)
      expect(first.body[field]).toEqual([full.body[field][0]])
      expect(first.body.page_info.has_next_page).toBe(true)
      const defaultPage = await guest.get(url).expect(200)
      expect(defaultPage.body[field]).toEqual(first.body[field])
      const next = await guest
        .get(url)
        .query({ after: first.body.page_info.end_cursor })
        .expect(200)
      expect(next.body[field]).toEqual([full.body[field][1]])
      expect(next.body.page_info.has_next_page).toBe(false)
    },
  )
})
