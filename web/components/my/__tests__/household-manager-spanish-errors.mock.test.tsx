import { HouseholdManager } from '../household-manager'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { ApiError } from '@vouchington/api-client'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'

const { mockLoad, mockRemove, toastMock } = vi.hoisted(() => ({
  mockLoad: vi.fn<VitestLooseMock>(),
  mockRemove: vi.fn<VitestLooseMock>(),
  toastMock: { error: vi.fn<VitestLooseMock>(), success: vi.fn<VitestLooseMock>() },
}))

vi.mock(import('sonner'), async importOriginal => {
  const actual = await importOriginal()
  return {
    ...actual,
    toast: Object.assign(vi.fn<typeof actual.toast>(), actual.toast, toastMock),
  }
})
vi.mock(import('@/lib/api/client'), () => ({
  createHousehold: vi.fn<VitestLooseMock>().mockResolvedValue({
    household: { id: 'new', owner_user_id: 'owner', updated_at: '2026-07-02T00:00:00Z' },
  }),
  getHouseholdMembershipsClient: mockLoad,
  removeHouseholdMembership: mockRemove,
}))

import { HouseholdSectionController } from '../household-section-controller'
import { allByPw, makeSection } from '../../../test-helpers/components/my/household-manager'

function renderInSpanish(section = makeSection()) {
  render(
    <UiLocaleProvider uiLocale='es'>
      <HouseholdSectionController
        initialSection={section}
        onFinancialAccessChange={() => undefined}
        sharedCount={0}
        sharedIndex={0}
      />
    </UiLocaleProvider>,
  )
}

async function removeOnlyMember() {
  fireEvent.click(screen.getByRole('button', { name: 'Eliminar' }))
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }))
  })
}

describe('household messages in Spanish', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mergeMessages('es', esMessages)
  })

  it('confirms household creation', async () => {
    render(
      <UiLocaleProvider uiLocale='es'>
        <HouseholdManager
          initialOwnedSection={null}
          initialSharedPage={{
            results: [],
            page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
          }}
          ownedProbeSucceeded
          sharedLoadError={false}
        />
      </UiLocaleProvider>,
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Crear hogar' }))
    })
    expect(toastMock.success).toHaveBeenCalledExactlyOnceWith('Hogar creado')
  })

  it('keeps an absent member off the list after a stale confirmation', async () => {
    mockRemove.mockRejectedValueOnce(new ApiError('Membership not found', 404))
    renderInSpanish()
    await removeOnlyMember()

    expect(allByPw('household-member-row')).toHaveLength(0)
    expect(toastMock.error).toHaveBeenCalledExactlyOnceWith(
      'Esta membresía del hogar ya no está activa.',
    )
  })

  it('restores the member and explains a failed removal', async () => {
    mockRemove.mockRejectedValue(new ApiError('Internal Server Error', 500))
    renderInSpanish()
    await removeOnlyMember()

    expect(allByPw('household-member-row')).toHaveLength(1)
    expect(toastMock.error).toHaveBeenCalledExactlyOnceWith('No se pudo quitar al miembro')
  })

  it('confirms a removal', async () => {
    mockRemove.mockResolvedValue(undefined)
    renderInSpanish()
    await removeOnlyMember()

    expect(allByPw('household-member-row')).toHaveLength(0)
    expect(toastMock.success.mock.calls[0]![0]).toBe('Miembro quitado')
  })

  it('explains a failed retry of the member list', async () => {
    mockLoad.mockRejectedValue(new ApiError('Internal Server Error', 500))
    renderInSpanish(makeSection({ memberships: [], membershipLoadError: true }))
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Reintentar' }))
    })

    expect(toastMock.error.mock.calls[0]![0]).toBe('No se pudieron cargar los miembros del hogar')
  })
})
