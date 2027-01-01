import { ApiError } from '@vouchington/api-client'
import { describe, it, expect } from 'vitest'
import { EditRetry } from '../edit-retry'
import { changedFields } from '../changed-fields'

describe('EditRetry', () => {
  it('remembers an uncertain field through a rejected retry until a confirmed save', async () => {
    const retry = new EditRetry()
    const saved = { title: 'Trip', subtitle: '', visibility: 'private' }
    const changes = () => changedFields(saved, saved, retry.pending('list'))
    const timeout = new ApiError('Timeout', 504)
    await expect(
      retry.send('list', { visibility: 'unlisted' }, () => Promise.reject(timeout)),
    ).rejects.toBe(timeout)
    const rejected = new ApiError('Conflict', 409)
    await expect(
      retry.send('list', { title: 'New title', ...changes() }, () => Promise.reject(rejected)),
    ).rejects.toBe(rejected)
    expect(changes()).toStrictEqual({ visibility: 'private' })
    expect(changedFields(saved, saved, retry.pending('other'))).toStrictEqual({})
    await retry.send('list', changes(), () => Promise.resolve())
    expect(changes()).toStrictEqual({})
  })
})
