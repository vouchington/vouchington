import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'

const h = vi.hoisted(() => ({
  AppealDraftReconciliationTimeoutError: class extends Error {},
  mockApproveAppeal: vi.fn<VitestLooseMock>(),
  mockSendAppealResolution: vi.fn<VitestLooseMock>(),
  mockResolveAppeal: vi.fn<VitestLooseMock>(),
  mockEnqueueAppealAIDraftRerun: vi.fn<VitestLooseMock>(),
  mockReconcileAppealAIDraft: vi.fn<VitestLooseMock>(),
  mockUpdateAppealDraft: vi.fn<VitestLooseMock>(),
  mockGetModerationAppeal: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
  mockListModerationAppealsClient: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/appeals'), () => ({
  AppealDraftReconciliationTimeoutError: h.AppealDraftReconciliationTimeoutError,
  approveAppeal: h.mockApproveAppeal,
  sendAppealResolution: h.mockSendAppealResolution,
  resolveAppeal: h.mockResolveAppeal,
  enqueueAppealAIDraftRerun: h.mockEnqueueAppealAIDraftRerun,
  reconcileAppealAIDraft: h.mockReconcileAppealAIDraft,
  updateAppealDraft: h.mockUpdateAppealDraft,
  getModerationAppealClient: h.mockGetModerationAppeal,
  listModerationAppealsClient: h.mockListModerationAppealsClient,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: h.mockOnError }))

import { AppealsClient } from '../appeals-client'
import { makeAppeal, makeAppealsData } from '@/test-helpers/appeals-client-fixtures'

describe('AppealsClient — dialog focus return', () => {
  afterEach(() => {
    vi.resetAllMocks()
  })

  it('returns focus to the Review button on Escape after async open disabled it', async () => {
    const appeal = makeAppeal()
    const deferred = Promise.withResolvers<typeof appeal>()
    h.mockGetModerationAppeal.mockReturnValueOnce(deferred.promise)

    render(
      <UiLocaleProvider uiLocale='en'>
        <AppealsClient
          viewerTier='staff'
          viewerRole='administrator'
          data={makeAppealsData([appeal])}
        />
      </UiLocaleProvider>,
    )

    const opener = screen.getByRole('button', { name: 'Review' })
    opener.focus()
    expect(opener).toHaveFocus()

    fireEvent.click(opener)
    expect(opener).toBeDisabled()
    // Simulate the browser dropping focus from a disabled button to document.body.
    opener.blur()

    await act(async () => {
      deferred.resolve(appeal)
    })

    const dialog = await screen.findByRole('dialog')
    fireEvent.keyDown(dialog, { key: 'Escape' })

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await waitFor(() => expect(opener).toHaveFocus())
  })
})
