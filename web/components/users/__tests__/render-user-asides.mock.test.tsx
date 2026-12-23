import { RequestSection } from '@/components/shared/request-section'
import { render } from '@testing-library/react'
import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTranslations } from '@/lib/i18n/get-translations'
import { renderUserAsides } from '../render-user-asides'

const { communities, tags, context, captureException } = vi.hoisted(() => ({
  communities: vi.fn<VitestLooseMock>(async () => null),
  tags: vi.fn<VitestLooseMock>(async () => null),
  context: vi.fn<VitestLooseMock>(async () => null),
  captureException: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/server'), () => ({ getUserVouchContext: context }))
vi.mock(import('@sentry/nextjs'), () => ({ captureException }))
vi.mock(import('@/components/asides/popular-communities-aside'), () => ({
  PopularCommunitiesAside: communities,
}))
vi.mock(import('../user-tags-aside'), () => ({ UserTagsAside: tags }))
vi.mock(import('../user-vouch-election-aside'), () => ({ UserVouchElectionAside: () => <div /> }))
vi.mock(import('../user-vouch-follow-context'), () => ({ default: () => null }))

const hidden = { isVisible: false, canManageUserTags: false, canCreateTrustSignal: false }

describe('profile sidebar requests', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  it('keeps anonymous reads in the existing server component', async () => {
    renderUserAsides('alice', 'Alice', hidden, false, await getTranslations())
    expect(context).not.toHaveBeenCalled()
    expect(tags).not.toHaveBeenCalled()
    expect(communities).not.toHaveBeenCalled()
  })

  it('asks only for popular communities on the viewer’s own empty profile', async () => {
    const aside = renderUserAsides('alice', 'Alice', hidden, true, await getTranslations())
    expect(context).not.toHaveBeenCalled()
    expect(tags).not.toHaveBeenCalled()
    expect(aside.props.children.at(-1).type).toBe(communities)
  })

  it('leaves a private profile’s communities to the section itself', async () => {
    const aside = renderUserAsides('alice', 'Alice', hidden, false, await getTranslations())
    expect(aside.props.children.type).toBe(communities)
  })

  it('shares the vouch result and preserves the order of all four sections', async () => {
    const data = { election_vote: null }
    context.mockResolvedValueOnce(data)
    tags.mockResolvedValueOnce(<div>Tags</div>)
    const aside = renderUserAsides(
      'alice',
      'Alice',
      { ...hidden, isVisible: true },
      false,
      await getTranslations(),
    )
    const [election, following, tagList, popular] = aside.props.children
    const vote = await RequestSection(election.props)
    const follow = await RequestSection(following.props)
    expect(vote).toMatchObject({ props: { context: data, userId: 'alice' } })
    expect(follow).toMatchObject({ props: { context: data } })
    expect(context).toHaveBeenCalledOnce()
    const { container } = render(await RequestSection(tagList.props))
    expect(container).toHaveTextContent('Tags')
    expect(popular.type).toBe(communities)
  })

  it('starts all sections together and reports one shared vouch failure', async () => {
    const failure = new Error('unavailable')
    const pending = Promise.withResolvers<null>()
    context.mockReturnValueOnce(pending.promise)
    renderUserAsides(
      'alice',
      'Alice',
      { ...hidden, isVisible: true },
      false,
      await getTranslations(),
    )
    expect(context).toHaveBeenCalledExactlyOnceWith('alice')
    expect(tags).toHaveBeenCalledOnce()
    pending.reject(failure)
    await expect(pending.promise).rejects.toBe(failure)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'user-vouch-context' },
    })
  })
})
