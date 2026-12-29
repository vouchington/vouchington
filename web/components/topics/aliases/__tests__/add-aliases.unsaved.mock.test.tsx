import { fireEvent, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { createTopicAliases, fetchTopicAliases } from '@/lib/api/client/topics'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { AliasesClient } from '../aliases-client'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/topics'), () => ({
  fetchTopicAliases: vi.fn<VitestLooseMock>(),
  createTopicAliases: vi.fn<VitestLooseMock>(),
  deleteTopicAlias: vi.fn<VitestLooseMock>(),
}))

const page = {
  results: [],
  page_info: { has_next_page: false, end_cursor: null, start_cursor: null },
}

describe('adding topic aliases with unsent text', () => {
  it('asks until the aliases are cleared or added', async () => {
    vi.mocked(createTopicAliases).mockResolvedValue(undefined as never)
    vi.mocked(fetchTopicAliases).mockResolvedValue(page)
    renderWithSiteLink(
      <AliasesClient
        topic={makeTopic()}
        initialData={page}
      />,
    )
    typeInto(/Aliases \(/, 'one, two')
    expect(asksThenStays()).toBe(true)
    typeInto(/Aliases \(/, '')
    expect(asksThenStays()).toBe(false)
    typeInto(/Aliases \(/, 'one, two')
    fireEvent.click(screen.getByRole('button', { name: 'Add Aliases' }))
    await waitFor(() => expect(screen.getByLabelText(/Aliases \(/)).toHaveValue(''))
    expect(asksThenStays()).toBe(false)
  })

  it('still asks while the fields are locked for a save, and after it fails', async () => {
    const save = Promise.withResolvers<never>()
    vi.mocked(createTopicAliases).mockReturnValue(save.promise)
    renderWithSiteLink(
      <AliasesClient
        topic={makeTopic()}
        initialData={page}
      />,
    )
    const field = screen.getByLabelText(/Aliases \(/)
    typeInto(/Aliases \(/, 'one, two')
    fireEvent.click(screen.getByRole('button', { name: 'Add Aliases' }))
    await waitFor(() => expect(field).toBeDisabled())
    expect(asksThenStays()).toBe(true)

    save.reject(new Error('offline'))
    await waitFor(() => expect(field).toBeEnabled())
    expect(field).toHaveValue('one, two')
    expect(asksThenStays()).toBe(true)
  })
})
