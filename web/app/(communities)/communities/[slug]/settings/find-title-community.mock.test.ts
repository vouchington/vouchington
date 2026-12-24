import '@/test-helpers/i18n/mock-json-messages'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Metadata } from 'next'
import { getCommunity } from '@/lib/api/server'
import { getModmailThreadServer } from '@/lib/api/server/modmail'
import { getCurrentUser } from '@/lib/auth/get-current-user'
import { generateMetadata as settings } from './page'
import { generateMetadata as applications } from './applications/page'
import { generateMetadata as invites } from './invites/page'
import { generateMetadata as modLog } from './modlog/page'
import { generateMetadata as pinnedPosts } from './pinned-posts/page'
import { generateMetadata as analytics } from './moderation/analytics/page'
import { generateMetadata as modmailThread } from './moderation/modmail/[threadId]/page'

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
      default: () => null,
    }) as unknown as typeof import('@/components/admin/moderation-analytics/moderation-analytics-dashboard'),
)

type TitledPage = (props: {
  params: Promise<{ slug: string; threadId: string }>
  searchParams: Promise<Record<string, never>>
}) => Promise<Metadata>

const pages: [string, TitledPage][] = [
  ['Settings', settings],
  ['Applications', applications],
  ['Invites', invites],
  ['Mod Log', modLog],
  ['Pinned Posts', pinnedPosts],
  ['Moderation Analytics', analytics],
  ['Modmail Thread', modmailThread],
]

async function titlesFor(role: string | null, siteRoles: string[] = [], removedAt?: string) {
  vi.mocked(getCurrentUser).mockResolvedValue({ id: 'user-1', roles: siteRoles } as never)
  vi.mocked(getCommunity).mockResolvedValue({
    community: { name: 'Rewards' },
    membership: role ? { role, removed_at: removedAt ?? null } : null,
  } as never)
  const all = await Promise.all(
    pages.map(([, generateMetadata]) =>
      generateMetadata({
        params: Promise.resolve({ slug: 'rewards', threadId: 'thread-1' }),
        searchParams: Promise.resolve({}),
      }),
    ),
  )
  return all.flatMap(({ title }) => (title ? [title] : []))
}

describe('tab titles of community settings pages', () => {
  beforeEach(() => {
    vi.mocked(getModmailThreadServer).mockResolvedValue(null)
  })

  it('names every page for the owner', async () => {
    vi.mocked(getModmailThreadServer).mockResolvedValue({ thread: {} } as never)

    expect(await titlesFor('owner')).toEqual(pages.map(([name]) => `${name}: Rewards`))
  })

  it.each([
    ['someone who is not a member', null, undefined],
    ['a former owner', 'owner', '2026-01-01T00:00:00Z'],
  ])('names no page for %s', async (_name, role, removedAt) => {
    expect(await titlesFor(role, [], removedAt)).toEqual([])
  })

  it('names only the analytics for a regular member', async () => {
    expect(await titlesFor('member')).toEqual(['Moderation Analytics: Rewards'])
  })

  it('names every page but the modmail thread when the thread does not exist', async () => {
    expect(await titlesFor('owner')).toEqual(
      pages.flatMap(([name]) => (name === 'Modmail Thread' ? [] : [`${name}: Rewards`])),
    )
  })

  it('names the pages that site moderators can open', async () => {
    vi.mocked(getModmailThreadServer).mockResolvedValue({ thread: {} } as never)

    expect(await titlesFor(null, ['moderator'])).toEqual([
      'Mod Log: Rewards',
      'Moderation Analytics: Rewards',
      'Modmail Thread: Rewards',
    ])
  })

  it('names the thread for the person it is about', async () => {
    vi.mocked(getModmailThreadServer).mockResolvedValue({ thread: {} } as never)

    expect(await titlesFor(null)).toEqual(['Modmail Thread: Rewards'])
  })
})
