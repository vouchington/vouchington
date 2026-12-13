import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { EvalKeyRemoval } from './eval-key-removal'
import { removeEvalKey } from '@/lib/api/client/personal-evals'

vi.mock(import('@/lib/api/client/personal-evals'), () => ({
  removeEvalKey: vi.fn<typeof removeEvalKey>(),
}))

describe('personal key removal in privacy settings', () => {
  const keys = [{ provider: 'gemini', last_four: '1234', id: 'saved' }]
  it('revokes an owned credential without a community or moderator context', async () => {
    render(<EvalKeyRemoval initialKeys={keys} />)
    expect(screen.getByText(/gemini.*1234/)).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Remove key' }))
    await waitFor(() => expect(screen.queryByText(/gemini/)).toBeNull())
    expect(removeEvalKey).toHaveBeenCalledWith('saved')
  })
  it('retains the key after a failed removal', async () => {
    vi.mocked(removeEvalKey).mockRejectedValueOnce(new Error('offline'))
    render(<EvalKeyRemoval initialKeys={keys} />)
    const button = screen.getByRole('button', { name: 'Remove key' })
    fireEvent.click(button)
    await waitFor(() => expect(button).toBeEnabled())
    expect(screen.getByText(/gemini.*1234/)).toBeVisible()
  })
})
