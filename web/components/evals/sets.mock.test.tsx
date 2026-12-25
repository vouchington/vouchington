import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { describe, it, expect, vi } from 'vitest'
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

function Page() {
  const model = useEvalWorkspace({ initial: workspace as unknown as Workspace })
  return <Sets model={model} />
}

describe('evaluation set form after a failed create', () => {
  it('still shows the picked set type, and creates that type on retry', async () => {
    post.mockRejectedValue(new Error('unavailable'))
    render(<Page />)
    const setType = screen.getByLabelText(/Set type/)
    fireEvent.change(setType, { target: { value: 'topics' } })
    const create = screen.getByRole('button', { name: 'Create set' })

    fireEvent.click(create)
    await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())

    expect(setType).toHaveValue('topics')
    expect(screen.queryByLabelText(/Classifier slug/)).toBeNull()
    fireEvent.click(create)
    await waitFor(() => expect(mockOnError).toHaveBeenCalledTimes(2))
    expect(post).toHaveBeenLastCalledWith('/api/v1/evals', { graderKind: 'topics' })
  })

  it('keeps the typed classifier slug until the set is created', async () => {
    post.mockRejectedValue(new Error('unavailable'))
    render(<Page />)
    const slug = screen.getByLabelText(/Classifier slug/)
    fireEvent.change(slug, { target: { value: 'news' } })
    const create = screen.getByRole('button', { name: 'Create set' })

    mockOnError.mockClear()
    fireEvent.click(create)
    await waitFor(() => expect(mockOnError).toHaveBeenCalledOnce())
    expect(slug).toHaveValue('news')

    post.mockResolvedValue({ id: 's' })
    get.mockResolvedValue(workspace)
    fireEvent.click(create)
    await waitFor(() => expect(slug).toHaveValue(''))
    expect(post).toHaveBeenLastCalledWith('/api/v1/evals', { classifier: 'news' })
  })
})
