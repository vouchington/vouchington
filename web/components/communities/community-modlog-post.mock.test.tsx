import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { CommunityModlogPanel } from './community-modlog-panel'
import type { Community, ModlogPostView, CommunityModlogResponseBody } from '@/types/api-responses'

const fetchModlogMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const feedbackMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const onSuccessMock = vi.hoisted(() => vi.fn<VitestLooseMock>())
const pushMock = vi.hoisted(() => vi.fn<VitestLooseMock>())

vi.mock(import('next/navigation'), () => ({
  useRouter: () => ({ push: pushMock }) as never,
}))

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<VitestLooseMock>(),
  onSuccess: onSuccessMock,
}))

vi.mock(import('@/lib/api/client'), () => ({
  fetchCommunityModlog: fetchModlogMock,
}))
vi.mock(import('@/lib/api/client/community-automod'), () => ({
  recordCommunityAutomodFeedback: feedbackMock,
}))

const community = { id: 'c-1', slug: 'test-community', name: 'Test' } as Community

const post: ModlogPostView = {
  id: 'p-1',
  post_type: 'discussion',
  title_state: 'shown',
  title: 'Buy followers today',
  declared_language: null,
  lingua_rs_detected_language: null,
  can_open: true,
  slug: 'buy-followers',
  root_post_id: null,
  root_post_type: null,
  root_slug: null,
  reinstate_source_key: 'community_prompt:m-1',
}

function modlog(
  view: Partial<ModlogPostView>,
  rule?: { rule_text: string | null },
  actionType: 'remove' | 'approve' | 'hold' = 'remove',
): CommunityModlogResponseBody {
  return {
    results: [{ __entity_type: 'moderator_action', id: 'a-1' }],
    page_info: { has_next_page: false, end_cursor: null, start_cursor: 'a-1' },
    moderator_actions: {
      'a-1': {
        id: 'a-1',
        community_id: 'c-1',
        actor_user_id: null,
        action_type: actionType,
        post_id: 'p-1',
        target_user_id: null,
        report_id: null,
        review_dispute_id: null,
        community_application_id: null,
        reason: null,
        metadata: {},
        created_at: '2026-06-01T10:00:00.000Z',
      },
    },
    users: {},
    posts: { 'p-1': { ...post, ...view } },
    automod_rules: rule ? { 'a-1': rule } : {},
  }
}

function renderPanel(data: CommunityModlogResponseBody) {
  return render(
    <CommunityModlogPanel
      community={community}
      initialData={data}
    />,
  )
}

describe('CommunityModlogPanel post rows', () => {
  beforeEach(() => {
    fetchModlogMock.mockReset()
    feedbackMock.mockReset()
    onSuccessMock.mockReset()
    pushMock.mockReset()
  })

  it('links the title of a post the viewer can open and names the rule', () => {
    renderPanel(modlog({}, { rule_text: 'No advertising' }))

    expect(screen.getByRole('link', { name: 'Buy followers today' })).toHaveAttribute(
      'href',
      '/discussion/buy-followers',
    )
    expect(screen.getByText('Rule: No advertising')).toBeVisible()
  })

  it('links a comment through its root post', () => {
    renderPanel(
      modlog({
        post_type: 'comment',
        title: null,
        slug: null,
        root_post_id: 'p-0',
        root_post_type: 'discussion',
        root_slug: 'root',
      }),
    )

    expect(screen.getByRole('link', { name: 'Comment' })).toHaveAttribute(
      'href',
      '/discussion/root/comment/p-1',
    )
  })

  it('shows the title without a link when the viewer cannot open the post', () => {
    renderPanel(modlog({ can_open: false, slug: null }))

    expect(screen.getByText('Buy followers today')).toBeVisible()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
  })

  it('does not name wording when none is recorded for the time automod acted', () => {
    renderPanel(modlog({}, { rule_text: null }))

    expect(
      screen.getByText("Automod acted. The rule's wording at that time is not available."),
    ).toBeVisible()
  })

  it.each([
    ['deleted', 'This post was deleted.'],
    ['unavailable', 'This post is unavailable.'],
  ] as const)('says a %s post is %s without a title or button', (title_state, message) => {
    renderPanel(modlog({ title_state, title: null, can_open: false, reinstate_source_key: null }))

    expect(screen.getByText(message)).toBeVisible()
    expect(screen.queryByRole('link')).not.toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Reinstate' })).not.toBeInTheDocument()
  })

  it.each([
    ['shown', 'Comment'],
    ['deleted', 'This comment was deleted.'],
    ['unavailable', 'This comment is unavailable.'],
  ] as const)('words a row about a comment that is %s as a comment', (title_state, message) => {
    renderPanel(
      modlog({
        post_type: 'comment',
        title_state,
        title: null,
        can_open: false,
        slug: null,
        reinstate_source_key: null,
      }),
    )

    expect(screen.getByText(message)).toBeVisible()
    expect(screen.queryByText(/post/i)).not.toBeInTheDocument()
  })

  it('moves focus to the row when a keyboard reinstate removes its button', async () => {
    feedbackMock.mockResolvedValue({ applied_action: true, returned_to_queue: false })
    fetchModlogMock.mockResolvedValue(modlog({ reinstate_source_key: null }))
    renderPanel(modlog({}))
    const button = screen.getByRole('button', { name: 'Reinstate' })
    const row = button.closest<HTMLElement>('[data-pw="community-modlog-row"]')

    button.focus()
    // Enter on a focused button reaches the page as a click with no pointer detail.
    fireEvent.click(button, { detail: 0 })

    await waitFor(() => {
      expect(button).not.toBeInTheDocument()
    })
    await waitFor(() => {
      expect(row).toHaveFocus()
    })
  })

  it('keeps focus on the button when a keyboard reinstate fails', async () => {
    const request = Promise.withResolvers<never>()
    feedbackMock.mockReturnValue(request.promise)
    renderPanel(modlog({}))
    const button = screen.getByRole('button', { name: 'Reinstate' })

    button.focus()
    fireEvent.click(button, { detail: 0 })
    await waitFor(() => {
      expect(button).toBeDisabled()
    })
    // A browser drops the focus of a button that becomes disabled; jsdom does not.
    button.blur()
    request.reject(new Error('Network error'))

    await waitFor(() => {
      expect(button).toHaveFocus()
    })
    expect(fetchModlogMock).not.toHaveBeenCalled()
  })

  it.each([
    [false, 'Post reinstated', undefined],
    [true, 'Returned to the approval queue', 'Approve it to publish it.'],
  ])(
    'says where a reinstated post went when returned_to_queue is %s',
    async (returned_to_queue, message, description) => {
      feedbackMock.mockResolvedValue({ applied_action: true, returned_to_queue })
      fetchModlogMock.mockResolvedValue(modlog({ reinstate_source_key: null }))
      renderPanel(modlog({}))

      fireEvent.click(screen.getByRole('button', { name: 'Reinstate' }))

      await waitFor(() => {
        expect(onSuccessMock).toHaveBeenCalled()
      })
      const [shown, options] = onSuccessMock.mock.calls[0]!
      expect(shown).toBe(message)
      expect(options?.description).toBe(description)
      options?.action?.onClick()
      expect(pushMock.mock.calls).toEqual(
        returned_to_queue ? [['/communities/test-community/settings/moderation?tab=posts']] : [],
      )
    },
  )

  it('labels the entry of a post returned to the queue', () => {
    const data = modlog({ reinstate_source_key: null }, undefined, 'hold')
    data.moderator_actions['a-1']!.metadata = { returned_to_queue: true }
    renderPanel(data)

    expect(screen.getByText('Returned to the approval queue')).toBeVisible()
  })

  it('offers no Reinstate on an approval entry', () => {
    renderPanel(modlog({}, undefined, 'approve'))

    expect(screen.queryByRole('button', { name: 'Reinstate' })).not.toBeInTheDocument()
  })

  it('reinstates through the Automod feedback action and re-reads the history', async () => {
    feedbackMock.mockResolvedValue({ applied_action: true })
    fetchModlogMock.mockResolvedValue(modlog({ reinstate_source_key: null }))
    renderPanel(modlog({}))

    fireEvent.click(screen.getByRole('button', { name: 'Reinstate' }))

    await waitFor(() => {
      expect(screen.queryByRole('button', { name: 'Reinstate' })).not.toBeInTheDocument()
    })
    expect(feedbackMock).toHaveBeenCalledWith('test-community', 'community_prompt:m-1', {
      outcome: 'false_positive',
      action: 'reinstate',
      reason_code: null,
      note: null,
    })
    expect(fetchModlogMock).toHaveBeenCalledWith('test-community')
  })
})
