import '@/test-helpers/next-navigation.mock-support'
import { fireEvent, render, screen } from '@testing-library/react'
import { vi } from 'vitest'
import type { ReviewDispute } from '@/types/review-disputes'

const h = vi.hoisted(() => ({
  mockApproveDispute: vi.fn<VitestLooseMock>(),
  mockSendDisputeResolution: vi.fn<VitestLooseMock>(),
  mockResolveDisputeRemove: vi.fn<VitestLooseMock>(),
  mockResolveDisputeAnnotate: vi.fn<VitestLooseMock>(),
  mockDismissDispute: vi.fn<VitestLooseMock>(),
  mockRerunDisputeAI: vi.fn<VitestLooseMock>(),
  mockReconcileDisputeAIDraft: vi.fn<VitestLooseMock>(),
  mockUpdateDisputeDraft: vi.fn<VitestLooseMock>(),
  mockGetAuthoritativeReviewDispute: vi.fn<VitestLooseMock>(),
  mockGetReviewDispute: vi.fn<VitestLooseMock>(),
  mockListReviewDisputesClient: vi.fn<VitestLooseMock>(),
  mockOnError: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client/disputes'), () => ({
  approveDispute: h.mockApproveDispute,
  sendDisputeResolution: h.mockSendDisputeResolution,
  resolveDisputeRemove: h.mockResolveDisputeRemove,
  resolveDisputeAnnotate: h.mockResolveDisputeAnnotate,
  dismissDispute: h.mockDismissDispute,
  rerunDisputeAI: h.mockRerunDisputeAI,
  reconcileDisputeAIDraft: h.mockReconcileDisputeAIDraft,
  updateDisputeDraft: h.mockUpdateDisputeDraft,
  getAuthoritativeReviewDisputeClient: h.mockGetAuthoritativeReviewDispute,
  getReviewDisputeClient: h.mockGetReviewDispute,
  listReviewDisputesClient: h.mockListReviewDisputesClient,
}))

vi.mock(import('@/lib/on-error/on-error'), () => ({ default: h.mockOnError }))

import { DisputesClient } from '@/components/disputes/disputes-client'
import { makeDispute, makeDisputesData } from '@/test-helpers/disputes-client-fixtures'

async function renderStaff(disputes: ReviewDispute[] = [makeDispute()]) {
  h.mockGetReviewDispute.mockResolvedValueOnce(disputes[0])
  render(
    <DisputesClient
      viewerTier='staff'
      data={makeDisputesData(disputes)}
    />,
  )
  fireEvent.click(screen.getByRole('button', { name: 'Review' }))
  await screen.findByRole('dialog')
}

export { h, renderStaff }
