import { describe, it, expect, vi } from 'vitest'
import { render, screen, fireEvent } from '@testing-library/react'
import ModeratorEvalsPage from '@/app/(communities)/communities/[slug]/settings/moderation/evals/page'
import { getMyEvalKeys } from '@/lib/api/server/evals'
import { RevokeEvalKeys } from './revoke'

const { get, post, put, remove, user, community, slot } = vi.hoisted(() => ({
  get: vi.fn<VitestLooseMock>(),
  post: vi.fn<VitestLooseMock>(),
  put: vi.fn<VitestLooseMock>(),
  remove: vi.fn<VitestLooseMock>(),
  user: vi.fn<VitestLooseMock>(),
  community: vi.fn<VitestLooseMock>(),
  slot: vi.fn<VitestLooseMock>(),
}))
vi.mock(
  import('@/lib/api/client/instance'),
  () =>
    ({
      clientApi: { get, post, put, delete: remove },
    }) as unknown as typeof import('@/lib/api/client/instance'),
)
vi.mock(
  import('@/lib/api/server/instance'),
  () => ({ serverApi: { get } }) as unknown as typeof import('@/lib/api/server/instance'),
)
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: user }))
vi.mock(
  import('@/lib/api/server'),
  () => ({ getCommunity: community }) as unknown as typeof import('@/lib/api/server'),
)
vi.mock(
  import('@/lib/api/server/community-automod'),
  () =>
    ({
      getCommunityClassifierSlot: slot,
    }) as unknown as typeof import('@/lib/api/server/community-automod'),
)
const keys = [{ id: 'k', provider: 'openai', last_four: '5678' }]
const page = () => ModeratorEvalsPage({ params: Promise.resolve({ slug: 'news' }) })
function fill(name: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
}
describe('moderator evaluations', () => {
  it('preserves login destination and hides evaluations from members', async () => {
    user.mockResolvedValueOnce(null)
    await expect(page()).rejects.toThrow(/NEXT_REDIRECT/)
    user.mockResolvedValueOnce({ id: 'u' })
    community.mockResolvedValueOnce({ membership: { role: 'member' } })
    await expect(page()).rejects.toThrow(/404/)
    expect(slot).not.toHaveBeenCalled()
  })
  it('allows personal examples and key management without a slot', async () => {
    user.mockResolvedValue({ id: 'u' })
    community.mockResolvedValue({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    slot.mockResolvedValue({ personal_evals_enabled: true })
    get.mockResolvedValue({
      keys,
      slot: false,
      can_write: true,
      results: [],
      page_info: { end_cursor: null },
    })
    post.mockResolvedValue({ id: 's' })
    render(await page())
    expect(screen.getByText(/No active slot/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Start full run' })).toBeNull()
    fill(/Custom text/, 'News')
    fill(/^Rule/, 'Relevant?')
    fireEvent.click(screen.getByText('Create custom set'))
    expect(await screen.findByText(/Custom example saved/)).toBeVisible()
    expect(post).toHaveBeenCalledWith('/api/v1/communities/c/personal-evals/suites', {
      text: 'News',
      rule: 'Relevant?',
      matches: false,
    })
    fireEvent.click(screen.getByText('Personal provider keys'))
    fill(/API key/, 'example')
    fireEvent.click(screen.getByText('Save key'))
    expect(await screen.findByText('Key saved.')).toBeVisible()
    expect(put).toHaveBeenCalledWith('/api/v1/communities/c/personal-evals', {
      provider: 'openai',
      api_key: 'example',
    })
    fireEvent.click(screen.getByText(/Remove openai/))
    expect(await screen.findByText('Key removed.')).toBeVisible()
    expect(remove).toHaveBeenCalledWith('/api/v1/my/eval-provider-keys/k')
  })
  it('retains a key on failed revocation and removes it after retry', async () => {
    get.mockResolvedValueOnce({ results: keys })
    const initial = await getMyEvalKeys()
    render(<RevokeEvalKeys initial={initial.results} />)
    remove.mockRejectedValueOnce(new Error('offline'))
    fireEvent.click(screen.getByText(/Remove openai/))
    expect(await screen.findByText(/Key removal failed/)).toBeVisible()
    fireEvent.click(screen.getByText(/Remove openai/))
    expect(await screen.findByText('Key removed.')).toBeVisible()
    expect(screen.queryByText(/Remove openai/)).toBeNull()
  })
})
