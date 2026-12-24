import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { useOwnBloomKeys } from '@voucha/test-helpers/own-bloom-keys'
import { bloomValkeyClient } from '../../../../data-stores/valkey/index.mts'
import * as bloomEnqueues from '../../../../queues/bloom-filters/enqueues.mts'
import * as bloomRepair from '../../../../services/entity-cache/bloom-filter-repair.mts'
import { recoverPostCreatedEffects } from '../post-created-recovery.mts'

const READY_KEY = 'bloom-filter:posts:ready'
const TOKEN_KEY = `${READY_KEY}:rebuild-token`

describe('post-created recovery Bloom add', () => {
  it('marks the posts filter unready and asks for a covering rebuild when the add fails', async () => {
    const keys = useOwnBloomKeys()
    const covering = vi
      .spyOn(bloomEnqueues, 'enqueueCoveringBloomBackfill')
      .mockResolvedValue(undefined as never)
    onTestFinished(() => covering.mockRestore())
    const add = vi.spyOn(bloomRepair, 'addEntityBloomKeys')
    onTestFinished(() => add.mockRestore())
    await bloomValkeyClient.set(READY_KEY, '1')
    await bloomValkeyClient.set(TOKEN_KEY, 'rebuild-in-progress')
    keys.failNextAdd()

    await recoverPostCreatedEffects({ id: randomUUID(), post_type: 'discussion' })

    // The recovery does not await the add.
    expect(add).toHaveBeenCalledOnce()
    await add.mock.results[0]!.value
    expect(covering).toHaveBeenCalledExactlyOnceWith({ entityType: 'posts' })
    expect(await bloomValkeyClient.get(READY_KEY)).toBeNull()
    expect(await bloomValkeyClient.get(TOKEN_KEY)).toBeNull()
  })
})
