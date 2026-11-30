import '@/test-helpers/i18n/mock-json-messages'
import { describe, expect, it, vi } from 'vitest'

const { mockGetCommunity } = vi.hoisted(() => ({ mockGetCommunity: vi.fn<VitestLooseMock>() }))

vi.mock(import('@/lib/api/server'), () => ({
  getCommunity: mockGetCommunity,
  getCommunityMembers: vi.fn<VitestLooseMock>(),
  getCommunityModlog: vi.fn<VitestLooseMock>(),
}))

const titles = [
  ['./apply/page', 'Apply'],
  ['./lists/[itemType]/page', 'Topics'],
  ['./members/page', 'Members'],
  ['./settings/applications/page', 'Applications'],
  ['./settings/invites/page', 'Invites'],
  ['./settings/moderation/page', 'Moderation'],
  ['./settings/modlog/page', 'Mod Log'],
  ['./settings/page', 'Settings'],
  ['./settings/pinned-posts/page', 'Pinned Posts'],
] as const

describe('community page titles', () => {
  it.each(titles)('%s uses a colon, not an em-dash', async (path, label) => {
    mockGetCommunity.mockResolvedValue({ community: { name: 'Rewards' } })
    const page = (await import(/* @vite-ignore */ path)) as {
      generateMetadata: (props: unknown) => Promise<{ title: string }>
    }
    const metadata = await page.generateMetadata({
      params: Promise.resolve({ slug: 'rewards', itemType: 'topics' }),
    })
    expect(metadata.title).toMatch(new RegExp(`^${label}: Rewards`))
    expect(metadata.title).not.toContain('—')
  })
})
