import * as psql from '@data-stores/psql'
import { describe, expect, it, vi } from 'vitest'
import { getListItemStorageConfig } from '../catalog.mts'
import { addListItems, removeListItem } from '../items.mts'
import type { ListItemType } from '../types.mts'

const kinds = { post: true, rss_feed_item: true } satisfies Record<ListItemType, true>

describe('list storage routing', () => {
  it.each(Object.keys(kinds) as ListItemType[])(
    'uses the catalog table and key for %s',
    async kind => {
      const { table, entityColumn } = getListItemStorageConfig(kind)
      const list = crypto.randomUUID()
      const id = crypto.randomUUID()
      const empty = { rows: [], rowCount: 0, fields: [], command: 'SELECT', oid: 0 }
      using write = vi.spyOn(psql, 'write').mockResolvedValue(empty)
      await addListItems(list, kind, [id])
      expect(write).toHaveBeenNthCalledWith(
        1,
        expect.stringContaining(`INSERT INTO ${table} (user_list_id, ${entityColumn})`),
        [list, [id]],
      )
      expect(write).toHaveBeenNthCalledWith(
        2,
        expect.stringContaining(
          `FROM ${table} li JOIN entity_facts ON entity_facts.entity_id = li.${entityColumn}`,
        ),
        [list, [id]],
      )
      await expect(removeListItem(list, kind, id)).rejects.toThrow('List item not found')
      expect(write).toHaveBeenLastCalledWith(expect.stringContaining(`UPDATE ${table}`), [list, id])
      expect(write).toHaveBeenLastCalledWith(expect.stringContaining(`AND ${entityColumn} = $2`), [
        list,
        id,
      ])
    },
  )
})
