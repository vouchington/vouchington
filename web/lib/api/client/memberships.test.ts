import { describe, expect, it, vi } from 'vitest'
import { clientApi } from './instance'
import { closeMembershipRefund } from './memberships'

describe('closeMembershipRefund', () => {
  it('posts the selected resolution to the specific refund and accepts an empty response', async () => {
    using post = vi.spyOn(clientApi, 'post').mockResolvedValue(undefined)
    await expect(closeMembershipRefund('operation/1', 'lost_dispute')).resolves.toBeUndefined()
    expect(post).toHaveBeenCalledExactlyOnceWith(
      '/api/v1/memberships/refund-operations/operation%2F1/resolution',
      { reason: 'lost_dispute' },
    )
  })
})
