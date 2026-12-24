import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { createHousehold, getHouseholdsClient } from '@/lib/api/client'
import { sharedSections } from '@/lib/household-list'
import { makeSection } from '@/test-helpers/components/my/household-manager'
import { HouseholdManager } from '../household-manager'

vi.mock(import('@/lib/api/client'), () => ({
  createHousehold: vi.fn<VitestLooseMock>(),
  getHouseholdsClient: vi.fn<VitestLooseMock>(),
  getHouseholdMembershipsClient: vi.fn<VitestLooseMock>(),
  removeHouseholdMembership: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/household-list'), () => ({ sharedSections: vi.fn<VitestLooseMock>() }))

const pageInfo = { has_next_page: false, start_cursor: null, end_cursor: null }

function renderManager(sharedLoadError: boolean) {
  render(
    <HouseholdManager
      initialOwnedSection={null}
      initialSharedPage={{ results: [], page_info: pageInfo }}
      ownedProbeSucceeded
      sharedLoadError={sharedLoadError}
    />,
  )
}

async function press(name: string) {
  const button = screen.getByRole('button', { name })
  button.focus()
  await act(async () => {
    fireEvent.click(button)
  })
}

describe('HouseholdManager keyboard focus', () => {
  it('moves to the new household after creating one', async () => {
    vi.mocked(createHousehold).mockResolvedValue({ household: makeSection().household })
    renderManager(false)

    await press('Create household')

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Your household' })).toHaveFocus(),
    )
  })

  it('leaves the focus alone after a click elsewhere while creating one', async () => {
    const created = Promise.withResolvers<Awaited<ReturnType<typeof createHousehold>>>()
    vi.mocked(createHousehold).mockReturnValue(created.promise)
    renderManager(false)

    await press('Create household')
    fireEvent.pointerDown(document.body)
    await act(async () => created.resolve({ household: makeSection().household }))

    expect(screen.getByRole('heading', { name: 'Your household' })).not.toHaveFocus()
  })

  it('leaves the focus alone after a click elsewhere during Retry', async () => {
    const loaded = Promise.withResolvers<Awaited<ReturnType<typeof getHouseholdsClient>>>()
    vi.mocked(getHouseholdsClient).mockReturnValue(loaded.promise)
    vi.mocked(sharedSections).mockReturnValue({ results: [], page_info: pageInfo })
    renderManager(true)

    await press('Retry')
    fireEvent.pointerDown(document.body)
    await act(async () => loaded.resolve({ results: [], page_info: pageInfo } as never))

    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument()
    expect(document.body).toHaveFocus()
  })

  it.each([
    ['the first shared household', ['shared-1', 'shared-2'], 'Shared household 1'],
    ['the end of the list without any', [], 'End of list'],
  ])('moves to %s after Retry', async (_name, ids, target) => {
    vi.mocked(getHouseholdsClient).mockResolvedValue({ results: [], page_info: pageInfo } as never)
    vi.mocked(sharedSections).mockReturnValue({
      results: ids.map(id => ({
        id,
        section: makeSection({
          household: { id, owner_user_id: `owner-${id}`, updated_at: '2026-07-01' },
          isOwner: false,
        }),
      })),
      page_info: pageInfo,
    })
    renderManager(true)

    await press('Retry')

    await waitFor(() => expect(screen.getByText(target)).toHaveFocus())
  })
})
