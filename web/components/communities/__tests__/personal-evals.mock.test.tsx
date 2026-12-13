import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, it, expect, vi } from 'vitest'
import { PersonalEvals } from '../personal-evals'

const { load, run } = vi.hoisted(() => ({
  load: vi.fn<VitestLooseMock>(),
  run: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/personal-evals'), () => ({
  personalEvals: () => ({
    load,
    run,
    create: vi.fn<VitestLooseMock>(),
    save: vi.fn<VitestLooseMock>(),
    remove: vi.fn<VitestLooseMock>(),
  }),
}))

describe('Personal evals', () => {
  it('warns about a different model and keeps suite identity after paging', async () => {
    const options = {
      keys: [{ provider: 'gemini', id: 'credential', last_four: '1234' }],
      models: { gemini: 'gemini-3.5-flash' },
      sets: [{ id: 'suite-aaaaaaaaaaaa', production: 'gpt-6-luna' }],
      next_cursor: 'cursor',
    }
    load
      .mockResolvedValueOnce(options)
      .mockResolvedValueOnce({
        ...options,
        sets: [{ id: 'suite-bbbbbbbbbbbb', production: 'gpt-6-luna' }],
        next_cursor: null,
      })
      .mockResolvedValue(options)
    render(<PersonalEvals slug='books' />)
    fireEvent.click(screen.getByRole('button', { name: 'Personal eval keys' }))
    expect(
      await screen.findByText('This run uses gemini-3.5-flash. Production uses gpt-6-luna.'),
    ).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Older suites' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Run suite bbbbbbbbbbbb' }))
    await waitFor(() => expect(run).toHaveBeenCalledWith('suite-bbbbbbbbbbbb', 'credential'))
  })
})
