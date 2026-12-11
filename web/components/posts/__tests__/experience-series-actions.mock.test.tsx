import { render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ExperienceSeriesActions } from '../experience-series-actions'

const { follow, bookmark } = vi.hoisted(() => ({
  follow: vi.fn<VitestLooseMock>(() => null),
  bookmark: vi.fn<VitestLooseMock>(() => null),
}))

vi.mock(import('@/components/shared/follow-button'), () => ({ FollowButton: follow }))
vi.mock(import('@/components/shared/entity-bookmark-button'), () => ({
  EntityBookmarkButton: bookmark,
}))

describe('ExperienceSeriesActions', () => {
  it('offers independent follow and subscription controls for the same series member', () => {
    render(<ExperienceSeriesActions postId='member-id' />)

    const target = { entityType: 'experience_series', entityId: 'member-id' }
    expect(follow).toHaveBeenCalledWith(target, undefined)
    expect(bookmark).toHaveBeenCalledWith({ ...target, preset: 'subscribe' }, undefined)
  })
})
