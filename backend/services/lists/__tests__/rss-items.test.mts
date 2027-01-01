import { paginationConfig } from '@services/pagination'
import { overrideDynamicConfigFieldsForTest } from '@voucha/test-helpers/dynamic-config'
import { createTestUser, insertTestList, insertTestPost } from '@voucha/test-helpers'
import { describe, expect, it, onTestFinished } from 'vitest'
import { getListRssEntryLimit, listRssConfig } from '../rss-config.mts'
import { getListRssItems } from '../rss-items.mts'
import { addListItem } from '../items.mts'

describe('public list RSS entries', () => {
  it('supports a raised setting and continues across the API page boundary', async () => {
    expect(getListRssEntryLimit()).toBe(100)
    onTestFinished(overrideDynamicConfigFieldsForTest(listRssConfig, { entry_limit: 200 }))
    expect(getListRssEntryLimit()).toBe(200)
    onTestFinished(overrideDynamicConfigFieldsForTest(paginationConfig, { max_limit: 1 }))
    const owner = await createTestUser()
    const list = await insertTestList({
      ownerUserId: owner.id,
      name: 'Reading',
      visibility: 'public',
    })
    const post = (title: string) =>
      insertTestPost({
        title,
        slug: `${title}-${owner.id}`,
        createdById: owner.id,
        markdown: title,
      })
    const older = await post('earlier')
    const newer = await post('later')
    await addListItem(list.id, 'post', older)
    await addListItem(list.id, 'post', newer)
    expect((await getListRssItems(list.id)).map(item => item.entity_id)).toEqual([newer, older])
  })
})
