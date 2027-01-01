import {
  mockBookmarkEntity,
  mockGetEntityBookmarks,
  mockUnbookmarkEntity,
} from '@/test-helpers/components/shared/entity-bookmark-button.mock-support'
import { ApiError } from '@vouchington/api-client'
import { describe, it, expect } from 'vitest'
import { saveEntityBookmark } from '../save-entity-bookmark'

describe('Confirming a user block after a lost reply', () => {
  it('accepts a committed block and removal only when the read confirms the requested state', async () => {
    mockBookmarkEntity.mockRejectedValueOnce(new ApiError('Timeout', 504))
    mockGetEntityBookmarks.mockResolvedValueOnce({ bookmarks: { block: true } })
    await expect(saveEntityBookmark('user', 'member', 'block', true)).resolves.toBe('confirmed')
    expect(mockGetEntityBookmarks).toHaveBeenCalledWith('user', 'member')
    mockUnbookmarkEntity.mockRejectedValueOnce(new Error('offline'))
    mockGetEntityBookmarks.mockResolvedValueOnce({ bookmarks: {} })
    await expect(saveEntityBookmark('user', 'member', 'block', false)).resolves.toBe('confirmed')
    expect(mockGetEntityBookmarks).toHaveBeenCalledTimes(2)
  })
  it('preserves the write failure if the block did not land', async () => {
    const failure = new ApiError('Timeout', 504)
    mockBookmarkEntity.mockRejectedValueOnce(failure)
    mockGetEntityBookmarks.mockResolvedValueOnce({ bookmarks: {} })
    await expect(saveEntityBookmark('user', 'member', 'block', true)).rejects.toBe(failure)
  })
  it('distinguishes an unconfirmed block from a refused write', async () => {
    const failure = new Error('No reply')
    mockBookmarkEntity.mockRejectedValueOnce(failure)
    mockGetEntityBookmarks.mockRejectedValueOnce(new Error('Read failed'))
    await expect(saveEntityBookmark('user', 'member', 'block', true)).resolves.toBe('unconfirmed')
  })
})
