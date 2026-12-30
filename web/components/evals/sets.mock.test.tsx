import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { Sets } from './sets'
import { useEvalWorkspace } from './use-eval-workspace'
import type { Workspace } from '@/types/evals'

const { mockOnError } = vi.hoisted(() => ({ mockOnError: vi.fn<VitestLooseMock>() }))
vi.mock(import('@/lib/on-error'), () => ({
  default: mockOnError,
  onSuccess: vi.fn<VitestLooseMock>(),
}))

const workspace = {
  keys: [],
  results: [],
  page_info: { end_cursor: null, has_next_page: false, start_cursor: null },
  slot: true,
  enabled: true,
  can_write: true,
  administrator: true,
}

function Page({ communityId }: { communityId?: string }) {
  const model = useEvalWorkspace({ initial: workspace as unknown as Workspace, communityId })
  return <Sets model={model} />
}

describe('creating a set', () => {
  beforeEach(() => {
    for (const mock of [get, post, mockOnError]) mock.mockReset()
    get.mockResolvedValue(workspace)
    post.mockResolvedValue({ id: 's' })
  })
  it.each([
    ['Post moderation', { classifier: 'post-classifier' }],
    ['Topic tagging', { classifier: 'tagging' }],
    ['Community rules', { classifier: 'community-moderation' }],
    ['Story clustering', { graderKind: 'story_choice' }],
    ['Story writing', { graderKind: 'story_post' }],
    ['Autotagger', { graderKind: 'topics' }],
  ])('creates a %s set from the dialog without typing a slug', async (name, body) => {
    render(<Page />)
    fireEvent.click(screen.getByRole('button', { name: 'New set' }))
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: new RegExp(`^${name}`) }))
    fireEvent.click(screen.getByRole('button', { name: 'Create set' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(post).toHaveBeenLastCalledWith('/api/v1/evals', body)
  })
  it('keeps the dialog and the picked type after a failed create', async () => {
    post.mockRejectedValueOnce(new Error('unavailable'))
    render(<Page />)
    fireEvent.click(screen.getByRole('button', { name: 'New set' }))
    const picked = screen.getByRole('radio', { name: /^Autotagger/ })
    fireEvent.click(picked)
    fireEvent.click(screen.getByRole('button', { name: 'Create set' }))
    await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())
    expect(picked).toBeChecked()
    await waitFor(() => expect(picked).toBeEnabled())
  })
})
