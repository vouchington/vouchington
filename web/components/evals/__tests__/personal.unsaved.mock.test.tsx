import { get, post } from '@/test-helpers/lib/api/eval-requests'
import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { Personal } from '../personal'
import { useEvalWorkspace } from '../use-eval-workspace'
import type { Workspace } from '@/types/evals'

vi.mock(import('next/navigation'), () => navMockModule)

const workspace = {
  keys: [{ id: 'k', provider: 'openai', last_four: '5678' }],
  results: [],
  page_info: { end_cursor: null, has_next_page: false, start_cursor: null },
  slot: false,
  enabled: true,
  can_write: true,
} as unknown as Workspace

function Form() {
  return <Personal model={useEvalWorkspace({ initial: workspace, communityId: 'c' })} />
}

describe('personal eval example with unsent text', () => {
  it('asks until the example is cleared or saved', async () => {
    get.mockResolvedValue(workspace)
    post.mockResolvedValue({ id: 's' })
    renderWithSiteLink(<Form />)
    typeInto(/Custom text/, 'News')
    expect(asksThenStays()).toBe(true)
    typeInto(/Custom text/, '')
    expect(asksThenStays()).toBe(false)
    typeInto(/Custom text/, 'News')
    typeInto(/^Rule$/, 'Relevant?')
    fireEvent.click(screen.getByText('Create custom set'))
    await waitFor(() => expect(screen.getByLabelText(/Custom text/)).toHaveValue(''))
    expect(asksThenStays()).toBe(false)
  })
})
