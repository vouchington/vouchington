import { randomUUID } from 'node:crypto'
import { describe, expect, it, onTestFinished, vi } from 'vitest'

import { useOwnBloomKeys } from '@voucha/test-helpers/own-bloom-keys'
import { bloomValkeyClient } from '../../../../data-stores/valkey/index.mts'
import * as bloomEnqueues from '../../../../queues/bloom-filters/enqueues.mts'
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
    await bloomValkeyClient.set(READY_KEY, '1')
    await bloomValkeyClient.set(TOKEN_KEY, 'rebuild-in-progress')
    keys.failNextAdd()

    await recoverPostCreatedEffects({ id: randomUUID(), post_type: 'discussion' })

    // The add is not awaited by the recovery.
    await expect.poll(() => covering.mock.calls).toEqual([[{ entityType: 'posts' }]])
    expect(await bloomValkeyClient.get(READY_KEY)).toBeNull()
    expect(await bloomValkeyClient.get(TOKEN_KEY)).toBeNull()
  })
})
