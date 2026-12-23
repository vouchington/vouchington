import { createTranslator } from '@ts-shared/ui-messages'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import type { Metadata } from 'next'
import { describe, expect, it, vi } from 'vitest'
import { getTranslations } from '@/lib/i18n/get-translations'
import { getCommunity } from '@/lib/api/server'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { generateMetadata as members } from '@/app/(communities)/communities/[slug]/members/page'
import { generateMetadata as settings } from '@/app/(communities)/communities/[slug]/settings/page'
import { generateMetadata as applications } from '@/app/(communities)/communities/[slug]/settings/applications/page'
import { generateMetadata as invites } from '@/app/(communities)/communities/[slug]/settings/invites/page'
import { generateMetadata as modLog } from '@/app/(communities)/communities/[slug]/settings/modlog/page'
import { generateMetadata as pinnedPosts } from '@/app/(communities)/communities/[slug]/settings/pinned-posts/page'
import { generateMetadata as moderation } from '@/app/(communities)/communities/[slug]/settings/moderation/page'
import { generateMetadata as analytics } from '@/app/(communities)/communities/[slug]/settings/moderation/analytics/page'
import { generateMetadata as modmailThread } from '@/app/(communities)/communities/[slug]/settings/moderation/modmail/[threadId]/page'

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/server'), { spy: true })
vi.mock(import('@/lib/api/server/modmail'), () => ({
  getModmailThreadServer: vi.fn<VitestLooseMock>(),
  getModmailThreadMessagesServer: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/auth/get-current-user'), () => ({
  getCurrentUser: vi.fn<VitestLooseMock>(),
}))
// The analytics page loads this part, but only its title is tested here.
vi.mock(
  import('@/components/admin/moderation-analytics/moderation-analytics-dashboard'),
  () =>
    ({
      default: () => <div />,
    }) as unknown as typeof import('@/components/admin/moderation-analytics/moderation-analytics-dashboard'),
)

type TitledPage = (props: {
  params: Promise<{ slug: string; threadId: string }>
  searchParams: Promise<Record<string, never>>
}) => Promise<Metadata>

describe('community page titles in Spanish', () => {
  it.each<[string, TitledPage]>([
    ['Miembros: Rewards', members],
    ['Configuración: Rewards', settings],
    ['Solicitudes: Rewards', applications],
    ['Invitaciones: Rewards', invites],
    ['Registro de moderación: Rewards', modLog],
    ['Publicaciones fijadas: Rewards', pinnedPosts],
    ['Moderación: Rewards', moderation],
    ['Análisis de moderación: Rewards', analytics],
    ['Hilo de modmail: Rewards', modmailThread],
  ])('shows "%s"', async (title, generateMetadata) => {
    vi.mocked(getTranslations).mockResolvedValue(createTranslator('es', esMessages))
    vi.mocked(getCurrentUser).mockResolvedValue({ id: 'user-1', roles: [] } as never)
    vi.mocked(getCommunity).mockResolvedValue({
      community: { name: 'Rewards' },
      membership: { role: 'owner', removed_at: null },
    } as never)

    const metadata = await generateMetadata({
      params: Promise.resolve({ slug: 'rewards', threadId: 'thread-1' }),
      searchParams: Promise.resolve({}),
    })

    expect(metadata.title).toBe(title)
  })
})
