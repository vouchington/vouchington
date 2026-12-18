import { get, post, put, remove } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import ModeratorEvalsPage, {
  generateMetadata,
} from '@/app/(communities)/communities/[slug]/settings/moderation/evals/page'

const { user, community, mockOnError, mockOnSuccess } = vi.hoisted(() => ({
  user: vi.fn<VitestLooseMock>(),
  community: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockOnSuccess: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => (key: string) =>
    key === 'evals.heading' ? 'Classifier evaluations' : key,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: mockOnError, onSuccess: mockOnSuccess }))
vi.mock(import('@/lib/auth/get-current-user'), () => ({ getCurrentUser: user }))
vi.mock(
  import('@/lib/api/server'),
  () => ({ getCommunity: community }) as unknown as typeof import('@/lib/api/server'),
)
const keys = [{ id: 'k', provider: 'openai', last_four: '5678' }]
const page = () => ModeratorEvalsPage({ params: Promise.resolve({ slug: 'news' }) })
const metadata = () => generateMetadata({ params: Promise.resolve({ slug: 'news' }) })
function fill(name: RegExp, value: string) {
  fireEvent.change(screen.getByLabelText(name), { target: { value } })
}
describe('moderator evaluations', () => {
  beforeEach(() => {
    mockOnError.mockReset()
    mockOnSuccess.mockReset()
  })
  it('preserves login destination and hides evaluations and title from unauthorized viewers', async () => {
    user.mockResolvedValueOnce(null)
    await expect(page()).rejects.toThrow(/NEXT_REDIRECT/)
    user.mockResolvedValueOnce(null)
    await expect(metadata()).resolves.toEqual({})
    user.mockResolvedValueOnce({ id: 'u' })
    community.mockResolvedValueOnce({ membership: { role: 'member' } })
    await expect(page()).rejects.toThrow(/404/)
    user.mockResolvedValueOnce({ id: 'u' })
    community.mockResolvedValueOnce({ membership: { role: 'member' } })
    await expect(metadata()).resolves.toEqual({})
    user.mockResolvedValueOnce({ id: 'u' })
    community.mockResolvedValueOnce({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    get.mockResolvedValueOnce(null)
    await expect(metadata()).resolves.toEqual({})
    user.mockResolvedValueOnce({ id: 'u' })
    community.mockResolvedValueOnce({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    get.mockResolvedValueOnce({
      keys,
      slot: false,
      enabled: true,
      can_write: true,
      results: [],
      page_info: {},
    })
    await expect(metadata()).resolves.toMatchObject({ title: 'Classifier evaluations' })
  })
  it('says moderator evals are off instead of listing no sets', async () => {
    user.mockResolvedValue({ id: 'u' })
    community.mockResolvedValue({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    get.mockResolvedValue({ keys: [], enabled: false, can_write: true, results: [], page_info: {} })
    render(await page())
    expect(screen.getByText('Moderator evals are turned off.')).toBeVisible()
    expect(screen.queryByText('No evaluation sets yet.')).toBeNull()
  })
  it('keeps Jev available for personal runs without offering a platform pilot', async () => {
    user.mockResolvedValue({ id: 'u' })
    community.mockResolvedValue({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    const suite = {
      id: 's',
      classifier: 'news',
      precision_floor: 0.8,
      created_at: '2026-01-01',
      grader_kind: 'classifier',
      has_cases: true,
      personal_allowed: true,
      prompt_id: 'active',
      active_provider: 'openai',
      active_platform_eligible: true,
      versions_next_cursor: 'recent',
      versions: [
        { id: 'recent', provider: 'gemini', created_at: '2026-02-01', platform_eligible: true },
      ],
    }
    get.mockImplementation(async (path: string) => ({
      page_info: {},
      results: path === '/api/v1/evals' ? [suite] : [],
      keys: [...keys, { id: 'router', provider: 'openrouter', last_four: '1234' }],
      slot: true,
      enabled: true,
      can_write: true,
    }))
    render(await page())
    fireEvent.click(screen.getByRole('button', { name: /news/ }))
    const tab = async (name: string) =>
      fireEvent.mouseDown(await screen.findByRole('tab', { name }), { button: 0 })
    await tab('Runs')
    const ready = () => waitFor(() => expect(screen.getByLabelText(/^Prompt/)).toBeEnabled())
    await ready()
    expect(screen.getByText('Start full run')).toBeEnabled()
    await tab('Cases')
    fireEvent.click(screen.getByText('Add case'))
    fill(/Source ID or text/, 'Unsaved case')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await tab('Runs')
    expect(screen.getByText(/Run with openai/)).toBeEnabled()
    const older = {
      results: [
        {
          ...suite,
          versions_next_cursor: null,
          versions: [
            { id: 'older', provider: 'openai', created_at: '2026-01-03', platform_eligible: true },
            { id: 'jev', provider: 'typesafe', created_at: '2026-01-02', platform_eligible: false },
          ],
        },
      ],
    }
    get.mockResolvedValueOnce({
      results: [
        {
          ...suite,
          versions_next_cursor: 'other',
          versions: [
            { id: 'other', provider: 'gemini', created_at: '2026-01-05', platform_eligible: true },
          ],
        },
      ],
    })
    fireEvent.click(screen.getByText('More versions'))
    await waitFor(() => expect(screen.getAllByRole('option', { name: /Version/ })).toHaveLength(2))
    await ready()
    get.mockResolvedValueOnce(older)
    fireEvent.click(screen.getByText('More versions'))
    await waitFor(() => expect(screen.queryByText('More versions')).toBeNull())
    await ready()
    expect(get).toHaveBeenCalledWith('/api/v1/evals', {
      searchParams: { setId: 's', versionBefore: 'recent', communityId: 'c' },
    })
    fill(/^Prompt/, 'jev')
    expect(screen.queryByText(/Run with openai/)).toBeNull()
    await tab('Cases')
    expect(screen.queryByRole('button', { name: 'Add case' })).toBeNull()
    await tab('Runs')
    expect(screen.queryByText('Start full run')).toBeNull()
    expect(screen.getByText(/Platform runs and pilots/)).toBeVisible()
    expect(screen.getByText(/Run with openrouter/)).toBeEnabled()
    fill(/^Prompt/, 'active')
    await tab('Cases')
    fireEvent.click(screen.getByText('Add case'))
    expect(screen.getByLabelText(/Source ID or text/)).toHaveValue('Unsaved case')
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await tab('Runs')
    fill(/^Prompt/, 'older')
    await tab('Cases')
    fireEvent.click(screen.getByText('Add case'))
    fill(/Classifier question/, 'Dogs?')
    get
      .mockResolvedValueOnce({
        results: [suite],
        keys,
        slot: true,
        enabled: true,
        can_write: true,
        page_info: {},
      })
      .mockResolvedValueOnce(older)
    fireEvent.click(screen.getByText('Add case and run pilot'))
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalledWith('Case added and pilot queued.'))
    await tab('Runs')
    await ready()
    expect(screen.getByLabelText(/^Prompt/)).toHaveValue('older')
    fill(/^Prompt/, 'active')
    fill(/^Prompt/, 'older')
    get
      .mockResolvedValueOnce({
        results: [suite],
        keys,
        slot: true,
        enabled: true,
        can_write: true,
        page_info: {},
      })
      .mockResolvedValueOnce(older)
    fireEvent.click(screen.getByText('Start full run'))
    await waitFor(() =>
      expect(mockOnSuccess).toHaveBeenCalledWith(
        'Run queued. Refresh results to check for completion.',
      ),
    )
    await tab('Runs')
    await ready()
    expect(screen.getByLabelText(/^Prompt/)).toHaveValue('older')
    expect(get).toHaveBeenCalledWith('/api/v1/evals', {
      searchParams: { communityId: 'c', setId: 's', versionId: 'older' },
    })
    await waitFor(() =>
      expect(post).toHaveBeenCalledWith(
        '/api/v1/evals/s/runs',
        expect.objectContaining({ promptVersionIds: ['older'] }),
      ),
    )
  })
  it('allows personal examples, personal runs, and key management without a slot', async () => {
    user.mockResolvedValue({ id: 'u' })
    community.mockResolvedValue({
      membership: { role: 'moderator' },
      community: { id: 'c', slug: 'news' },
    })
    const suite = {
      id: 's',
      classifier: 'community-moderation',
      created_at: '2026-01-01',
      prompt_id: 'active',
      active_provider: 'openai',
      active_platform_eligible: true,
      versions: [
        { id: 'draft', provider: 'openai', platform_eligible: true, created_at: '2026-01-02' },
      ],
      precision_floor: 0.8,
      has_cases: true,
      personal_allowed: true,
      grader_kind: 'classifier',
      can_calibrate: false,
    }
    const pageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }
    let created = false
    get.mockImplementation(async (path: string) => {
      if (path === '/api/v1/evals') {
        return {
          keys,
          slot: false,
          enabled: true,
          can_write: true,
          results: created ? [suite] : [],
          page_info: pageInfo,
        }
      }
      if (path === '/api/v1/evals/s/cases') {
        return {
          page_info: pageInfo,
          results: [
            {
              id: 'c',
              input_snapshot: { title: '', body: 'News' },
              priority: 'medium',
              required: true,
              expected_labels: [],
            },
          ],
        }
      }
      return { results: [], page_info: pageInfo }
    })
    post.mockImplementation(async (path: string) => {
      if (path === '/api/v1/communities/c/personal-evals/suites') created = true
      return { id: 's' }
    })
    render(await page())
    expect(screen.getByText(/No active slot/)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Start full run' })).toBeNull()
    fill(/Custom text/, 'News')
    fill(/^Rule/, 'Relevant?')
    fireEvent.click(screen.getByText('Create custom set'))
    await waitFor(() =>
      expect(mockOnSuccess).toHaveBeenCalledWith(
        'Custom example saved. Choose a personal key to start the run.',
      ),
    )
    expect(post).toHaveBeenCalledWith('/api/v1/communities/c/personal-evals/suites', {
      text: 'News',
      rule: 'Relevant?',
      matches: false,
    })
    fireEvent.mouseDown(await screen.findByRole('tab', { name: 'Runs' }), { button: 0 })
    const run = await screen.findByRole('button', { name: 'Run with openai · 5678' })
    await waitFor(() => expect(run).toBeEnabled())
    fill(/^Prompt/, 'draft')
    expect(screen.queryByText(/Compare a draft/)).toBeNull()
    fireEvent.click(run)
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalledWith('Personal run queued.'))
    expect(post).toHaveBeenCalledWith('/api/v1/evals/s/runs', {
      promptVersionIds: ['draft'],
      pilotCaseId: undefined,
      byoKeyId: 'k',
    })
    fireEvent.click(screen.getByText('Personal provider keys'))
    await waitFor(() => expect(screen.getByLabelText(/API key/)).toBeEnabled())
    fill(/API key/, 'example')
    fireEvent.click(screen.getByText('Save key'))
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalledWith('Key saved.'))
    expect(put).toHaveBeenCalledWith('/api/v1/communities/c/personal-evals', {
      provider: 'openai',
      api_key: 'example',
    })
    await waitFor(() => expect(screen.getByText(/Remove openai/)).toBeEnabled())
    fireEvent.click(screen.getByText(/Remove openai/))
    await waitFor(() => expect(mockOnSuccess).toHaveBeenCalledWith('Key removed.'))
    expect(remove).toHaveBeenCalledWith('/api/v1/my/eval-provider-keys/k')
  })
})
