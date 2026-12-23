import { createTestUser, insertTestList } from '@voucha/test-helpers'
import { withCapturedTestQueries } from '@voucha/test-helpers/query-capture'
import { describe, expect, it } from 'vitest'
import { caches } from '@services/entity-cache/caches'
import getListTool from './get-list.mts'

const ownerContext = (ownerId: string) => ({
  credentialOwnerId: ownerId,
  grantedScopes: ['lists:read', 'post-relations.owned-private:write'],
})

async function createPrivateList() {
  const owner = await createTestUser()
  const list = await insertTestList({
    ownerUserId: owner.id,
    name: 'Cached provenance',
    provenance: { createdVia: 'mcp', oauthClientId: null },
  })
  const read = async (who = owner) =>
    getListTool.function(who)({ list_id: list.id }, ownerContext(who.id) as never)
  return { owner, list, read }
}

describe('get_list provenance cache', () => {
  it('runs no provenance statement on a second call', async () => {
    const { list, read } = await createPrivateList()

    const cold = await withCapturedTestQueries(() => read())
    const warm = await withCapturedTestQueries(() => read())

    expect(cold.queries.map(query => query.text.match(/\/\* (\w+) \*\//)?.[1])).toEqual([
      'fetchListById',
      'getListProvenanceFacts',
    ])
    expect(warm.queries.map(query => query.text.match(/\/\* (\w+) \*\//)?.[1])).toEqual([
      'fetchListById',
    ])
    expect(cold.result).toMatchObject({ list: { id: list.id, provenance: expect.anything() } })
    expect(warm.result).toEqual(cold.result)
  })

  it('still refuses a private list to another user once its provenance is cached', async () => {
    const { list, read } = await createPrivateList()
    const stranger = await createTestUser()
    await read()
    expect(await caches.list_provenance.get(list.id)).toBeTruthy()

    expect(await read(stranger)).toEqual({ success: false, error: 'List not found' })
  })
})
