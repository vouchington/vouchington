import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'

const h = vi.hoisted(() => ({
  AppealDraftReconciliationTimeoutError: class extends Error {},
  mockApproveAppeal: vi.fn<VitestLooseMock>(),
  mockSendAppealResolution: vi.fn<VitestLooseMock>(),
  mockResolveAppeal: vi.fn<VitestLooseMock>(),
  mockEnqueueAppealAIDraftRerun: vi.fn<VitestLooseMock>(),
  mockReconcileAppealAIDraft: vi.fn<VitestLooseMock>(),
  mockUpdateAppealDraft: vi.fn<VitestLooseMock>(),
  mockGetAuthoritativeAppeal: vi.fn<VitestLooseMock>(),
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
  getAuthoritativeModerationAppealClient: h.mockGetAuthoritativeAppeal,
  getModerationAppealClient: h.mockGetModerationAppeal,
  listModerationAppealsClient: h.mockListModerationAppealsClient,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: h.mockOnError }))

import { AppealsClient } from '@/components/appeals/appeals-client'
import { makeAppeal, makeAppealsData } from '@/test-helpers/appeals-client-fixtures'
function renderStaffClient(data = makeAppealsData(), uiLocale = 'en') {
  return render(
    <UiLocaleProvider uiLocale={uiLocale}>
      <AppealsClient
        viewerTier='staff'
        viewerRole='administrator'
        data={data}
      />
    </UiLocaleProvider>,
  )
}

async function openStaffClient(appeals = [makeAppeal()]) {
  h.mockGetModerationAppeal.mockResolvedValueOnce(appeals[0])
  renderStaffClient(makeAppealsData(appeals))
  await act(async () => {
    fireEvent.click(screen.getAllByRole('button', { name: 'Review' })[0]!)
  })
}

async function clickApprove() {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /approve/i }))
  })
}

export { h, renderStaffClient, openStaffClient, clickApprove }
