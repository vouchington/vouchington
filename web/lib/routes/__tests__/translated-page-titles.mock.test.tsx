import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getCommunity } from '@/lib/api/server'
import { getModmailThreadServer } from '@/lib/api/server/modmail'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { createPostEditPage } from '../post-edit-factories'
import { generateMetadata as communityListMetadata } from '@/app/(communities)/communities/[slug]/lists/[itemType]/page'
import { generateMetadata as modmailMetadata } from '@/app/(messages)/messages/modmail/[communitySlug]/[threadId]/page'
import { generateMetadata as sessionRenewalMetadata } from '@/app/session-renewal/page'
import { generateMetadata as referralsMetadata } from '@/app/(my)/my/referrals/page'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server'), { spy: true })
vi.mock(import('@/lib/api/server/modmail'), { spy: true })
vi.mock(import('@/lib/auth/get-current-user'), { spy: true })
vi.mock(
  import('@/components/posts/edit-post-page'),
  () =>
    ({
      EditPostPage: ({ title }: { title: string }) => <h1>{title}</h1>,
    }) as unknown as typeof import('@/components/posts/edit-post-page'),
)
// The pages load these parts, but only their titles are tested here.
vi.mock(import('@/components/tags/manage-post-tags'), () => ({ ManagePostTags: () => <div /> }))
vi.mock(import('@/components/communities/community-list-items-list'), () => ({
  CommunityListItemsList: () => <div />,
}))
vi.mock(import('@/components/communities/add-community-list-item-form'), () => ({
  AddCommunityListItemForm: () => <div />,
}))
vi.mock(
  import('@/app/(communities)/communities/[slug]/settings/moderation/modmail/[threadId]/modmail-thread-client'),
  () => ({ ModmailThreadClient: () => <div /> }),
)
vi.mock(import('@/components/auth/session-renewal'), () => ({ SessionRenewal: () => <div /> }))
vi.mock(import('@/components/my/referral-clicks-page'), () => ({
  ReferralClicksPage: () => <div />,
}))

describe('page titles in Spanish', () => {
  beforeEach(() => {
    vi.mocked(getTranslations).mockResolvedValue(createTranslator('es', esMessages))
  })

  it.each([
    ['review', 'Editar reseña'],
    ['discussion', 'Editar discusión'],
    ['experience', 'Editar experiencia'],
    ['article', 'Editar artículo'],
    ['blog_post', 'Editar entrada de blog'],
  ] as const)('gives the %s edit page the same title and heading', async (postType, title) => {
    const { default: EditPage, generateMetadata } = createPostEditPage(postType, postType)

    render(await EditPage({ params: Promise.resolve({ id: 'post-1' }) }))

    expect(screen.getByRole('heading')).toHaveTextContent(title)
    expect((await generateMetadata()).title).toBe(title)
  })

  it.each([
    ['topics', 'Temas: lista de Rewards'],
    ['feeds', 'Fuentes: lista de Rewards'],
    ['posts', 'Publicaciones: lista de Rewards'],
    ['domains', 'Dominios: lista de Rewards'],
    ['urls', 'URL: lista de Rewards'],
  ])('names the community list of %s', async (itemType, title) => {
    vi.mocked(getCommunity).mockResolvedValue({ community: { name: 'Rewards' } } as never)

    const metadata = await communityListMetadata({
      params: Promise.resolve({ slug: 'rewards', itemType }),
    })

    expect(metadata.title).toBe(title)
  })

  it('titles a modmail thread with the community name, not the address in the link', async () => {
    const props = {
      params: Promise.resolve({ communitySlug: 'community-id', threadId: 'thread-1' }),
    }
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'member' } as never)
    vi.mocked(getModmailThreadServer).mockResolvedValue({
      thread: { community_name: 'Rewards' },
    } as never)
    expect((await modmailMetadata(props)).title).toBe('Modmail: Rewards')

    vi.mocked(getCurrentUser).mockResolvedValue(null)
    expect((await modmailMetadata(props)).title).toBe('Hilo de modmail')
  })

  it('titles session renewal and referrals', async () => {
    expect((await sessionRenewalMetadata()).title).toBe('Iniciar sesión')
    expect((await referralsMetadata()).title).toBe('Referidos')
  })
})
