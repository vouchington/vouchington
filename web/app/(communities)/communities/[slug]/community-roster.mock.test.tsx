import '@/test-helpers/i18n/mock-json-messages'
import { captureException } from '@sentry/nextjs'
import { ApiError } from '@vouchington/api-client'
import { renderToStaticMarkup } from 'react-dom/server'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getCommunityMembers } from '@/lib/api/server'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { CommunityRoster } from './community-roster'
import { loadStreamingRoster } from './load-community-role-members'

vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<typeof import('@/lib/auth/get-current-user').getCurrentUser>(),
}))

vi.mock(import('@sentry/nextjs'), () => ({ captureException: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/api/server'), () => ({ getCommunityMembers: vi.fn<VitestLooseMock>() }))

describe.each(['owner', 'moderator'])('community roster when the %s read fails', role => {
  const failure = new ApiError('unavailable', 500)
  const slug = 'rewards'

  beforeEach(() => {
    vi.mocked(captureException).mockClear()
    vi.mocked(getCommunityMembers).mockImplementation(async (_, options) => {
      if (options?.searchParams?.role === role) throw failure
      throw new ApiError('missing', 404)
    })
  })

  it('shows an inline error to a signed-in viewer of a non-streaming route', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'viewer', roles: [] } as never)
    const html = renderToStaticMarkup(await CommunityRoster({ slug }))
    const t = await getTranslations()
    expect(html).toContain('role="alert"')
    expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'community-roster' },
    })
  })

  it('shows an inline error to a signed-out viewer, whose page has no boundary', async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null)
    const html = renderToStaticMarkup(await CommunityRoster({ slug }))
    const t = await getTranslations()
    expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'community-roster' },
    })
  })

  it('observes the signed-in request before rendering and shows an inline error without reporting twice', async () => {
    const request = loadStreamingRoster(slug)
    await expect(request).resolves.toBeNull()
    expect(captureException).toHaveBeenCalledExactlyOnceWith(failure, {
      tags: { context: 'community-roster' },
    })
    const html = renderToStaticMarkup(await CommunityRoster({ slug, request }))
    const t = await getTranslations()
    expect(html).toContain('role="alert"')
    expect(html).toContain(t('extracted.app.error.somethingWentWrong_ab827e3f'))
    expect(captureException).toHaveBeenCalledOnce()
  })
})
