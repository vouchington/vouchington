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

  it('starts only popular communities on the viewer’s own profile', async () => {
    renderUserAsides('alice', 'Alice', hidden, true, await getTranslations())
    expect(context).not.toHaveBeenCalled()
    expect(tags).not.toHaveBeenCalled()
    expect(communities).toHaveBeenCalledOnce()
  })

  it('leaves a failed anonymous communities read to the route', async () => {
    const failure = new Error('unavailable')
    communities.mockRejectedValueOnce(failure)
    const aside = renderUserAsides('alice', 'Alice', hidden, false, await getTranslations())
    const child = aside.props.children
    expect(child.type).toBe(communities)
    await expect(child.type(child.props)).rejects.toBe(failure)
    expect(captureException).not.toHaveBeenCalled()
  })

  it('shows an owner the communities error and reports it once', async () => {
    const failure = new Error('unavailable')
    communities.mockRejectedValueOnce(failure)
    const aside = renderUserAsides('alice', 'Alice', hidden, true, await getTranslations())
    const section = aside.props.children.at(-1)
    expect(section.type).toBe(RequestSection)
    const { getByRole } = render(await RequestSection(section.props))
    expect(getByRole('alert')).toHaveTextContent(/something went wrong/i)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'user-popular-communities' },
    })
  })

  it('shares the vouch result and preserves the order of all four sections', async () => {
    const data = { election_vote: null }
    context.mockResolvedValueOnce(data)
    tags.mockResolvedValueOnce(<div>Tags</div>)
    communities.mockResolvedValueOnce(<div>Communities</div>)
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
    const { container } = render(
      <>
        {await RequestSection(tagList.props)}
        {await RequestSection(popular.props)}
      </>,
    )
    expect(container).toHaveTextContent('TagsCommunities')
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
    expect(communities).toHaveBeenCalledOnce()
    pending.reject(failure)
    await expect(pending.promise).rejects.toBe(failure)
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'user-vouch-context' },
    })
  })
})
