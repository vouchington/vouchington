import {
  makeRecommendationTableFixture,
  mockApprove,
  mockNav,
  mockOnError,
  mockUpdate,
  mockWithdraw,
  setTableUser,
} from '@/test-helpers/components/topic-recommendations/topic-recommendations-table.mock-support'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { TopicRecommendationsTable } from '../topic-recommendations-table'
import type { PostsResponseBody } from '@/types/api-responses'
import type { User } from '@/types/user'
import { makeTopicRecommendationMutationResponse } from '@/test-helpers/api-responses'

const { data } = makeRecommendationTableFixture()
const mockRouterRefresh = mockNav.refresh
const mockRouterPush = mockNav.push

vi.mock(
  import('@/components/shared/entity-action-icons'),
  () =>
    ({
      EntityActionIcons: {
        edit: () => <svg data-testid='edit-icon' />,
        recommendationDismiss: () => <svg data-testid='recommendation-dismiss-icon' />,
        recommendationWithdraw: () => <svg data-testid='recommendation-withdraw-icon' />,
      },
    }) as unknown as typeof import('@/components/shared/entity-action-icons'),
)

describe('TopicRecommendationsTable', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    setTableUser({ account_type: null, id: 'user-1', roles: [] } as User)
  })

  function renderTable({
    currentUserId = 'user-1',
    isAdmin = false,
    tableData = data,
  }: {
    currentUserId?: string
    isAdmin?: boolean
    tableData?: PostsResponseBody
  } = {}) {
    setTableUser({ account_type: null, id: currentUserId, roles: [] } as User)
    return render(
      <TopicRecommendationsTable
        data={tableData}
        isAdmin={isAdmin}
      />,
    )
  }

  it('renders recommendation rows and opens details dialog by clicking title', () => {
    const { container } = renderTable()

    expect(screen.getByText('Proposed Topic')).toBeInTheDocument()
    expect(container.querySelector('[data-pw="topic-recommendations-table"]')).not.toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Proposed Topic' }))
    expect(screen.getByText('Recommendation rationale')).toBeInTheDocument()
  })

  it('rejects a recommendation without its canonical post slug', () => {
    const post = data.posts['rec-1']!
    const missingSlugData: PostsResponseBody = {
      ...data,
      posts: { ...data.posts, 'rec-1': { ...post, slug: null } },
    }

    expect(() => renderTable({ tableData: missingSlugData })).toThrow(
      'Topic recommendation is missing its slug',
    )
  })

  it('lets admins approve from the modal', async () => {
    mockUpdate.mockResolvedValue(makeTopicRecommendationMutationResponse())
    mockApprove.mockResolvedValue({
      post: data.posts['rec-1']!,
      topic_id: 'topic-1',
      topic_slug: 'topic-slug-1',
      topic_type: 'topic',
    })

    renderTable({ isAdmin: true })

    fireEvent.click(screen.getByRole('button', { name: 'Proposed Topic' }))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByRole('button', { name: /Approve/ }))

    await waitFor(() => {
      expect(mockApprove).toHaveBeenCalledWith('rec-1')
    })
    expect(mockRouterPush).toHaveBeenCalledWith('/topic/topic-slug-1')
  })

  it('lets admins save changes from the modal', async () => {
    mockUpdate.mockResolvedValue(makeTopicRecommendationMutationResponse())

    const { baseElement } = renderTable({ isAdmin: true })

    fireEvent.click(screen.getByRole('button', { name: 'Proposed Topic' }))
    // Save Changes is a submit button inside the dialog form
    const dialogForm =
      baseElement
        .querySelector('[data-pw="topic-recommendation-dialog-footer"]')
        ?.closest('form') ?? baseElement.querySelector('form')
    expect(dialogForm).not.toBeNull()
    if (dialogForm) fireEvent.submit(dialogForm)

    await waitFor(() => {
      expect(mockUpdate).toHaveBeenCalledWith('rec-1', expect.anything())
      expect(screen.getByLabelText('Topic title')).toHaveValue('Topic')
    })
  })

  it('shows an error when saving changes fails', async () => {
    mockUpdate.mockRejectedValue(new Error('Save failed'))

    const { baseElement } = renderTable({ isAdmin: true })

    fireEvent.click(screen.getByRole('button', { name: 'Proposed Topic' }))
    const dialogForm =
      baseElement
        .querySelector('[data-pw="topic-recommendation-dialog-footer"]')
        ?.closest('form') ?? baseElement.querySelector('form')
    if (dialogForm) fireEvent.submit(dialogForm)

    await waitFor(() => {
      expect(mockOnError).toHaveBeenCalled()
    })
  })

  it('shows Withdraw for pending owner rows and removes the row after confirmation', async () => {
    mockWithdraw.mockResolvedValue(undefined)
    renderTable()

    const withdrawButton = screen.getByRole('button', { name: 'Withdraw' })
    expect(screen.getByRole('link', { name: 'Edit' })).toHaveAttribute(
      'href',
      '/topic-recommendations/proposed-topic-recommendation/edit',
    )
    expect(withdrawButton).toContainElement(screen.getByTestId('recommendation-withdraw-icon'))
    fireEvent.click(withdrawButton)
    fireEvent.click(
      within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Withdraw' }),
    )

    await waitFor(() => {
      expect(mockWithdraw).toHaveBeenCalledWith('rec-1')
    })
    await waitFor(() => {
      expect(screen.queryByText('Proposed Topic')).toBeNull()
    })
    expect(mockRouterRefresh).toHaveBeenCalled()
  })
})
