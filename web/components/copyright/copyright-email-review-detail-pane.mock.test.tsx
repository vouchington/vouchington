import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import {
  makeCopyrightEmailIntake,
  makeCopyrightEmailQueueItem,
} from '@/test-helpers/components/copyright/copyright-email-review'
import { createCopyrightEmailCorrespondenceDraft } from './copyright-email-correspondence-model'
import { CopyrightEmailReviewDetailPane } from './copyright-email-review-detail-pane'

const detailFixture = makeCopyrightEmailIntake()
const correspondenceDraftFixture = createCopyrightEmailCorrespondenceDraft()

vi.mock(import('./copyright-email-review-detail-state'), () => ({
  useCopyrightEmailReviewDetailState: () => ({
    detail: detailFixture,
    draft: null,
    loading: false,
    error: null,
    success: null,
    detailRefreshTimedOut: false,
    rationale: '',
    manualFallbackReason: '',
    replyEmail: '',
    correspondenceDraft: correspondenceDraftFixture,
    setError: vi.fn<VitestLooseMock>(),
    setSuccess: vi.fn<VitestLooseMock>(),
    setRationale: vi.fn<VitestLooseMock>(),
    setManualFallbackReason: vi.fn<VitestLooseMock>(),
    setReplyEmail: vi.fn<VitestLooseMock>(),
    setCorrespondenceDraft: vi.fn<VitestLooseMock>(),
    onChangeDraft: vi.fn<VitestLooseMock>(),
    selectQueueItem: vi.fn<VitestLooseMock>(),
    approve: vi.fn<VitestLooseMock>(),
    reject: vi.fn<VitestLooseMock>(),
    requestInformation: vi.fn<VitestLooseMock>(),
    admitCorrespondence: vi.fn<VitestLooseMock>(),
    rejectCorrespondence: vi.fn<VitestLooseMock>(),
    associateWithNotice: vi.fn<VitestLooseMock>(),
    recordLegalProcess: vi.fn<VitestLooseMock>(),
  }),
}))

vi.mock(import('./copyright-email-review-detail'), () => ({
  CopyrightEmailReviewDetail: () => <section data-testid='detail-stub'>Detail content</section>,
}))

vi.mock(import('./copyright-email-legal-process-action'), () => ({
  CopyrightEmailLegalProcessAction: () => <div data-testid='legal-process-stub' />,
}))

describe('CopyrightEmailReviewDetailPane', () => {
  it('shows the queue alongside the selected email detail', () => {
    render(
      <CopyrightEmailReviewDetailPane
        items={[makeCopyrightEmailQueueItem()]}
        refreshTimedOut={false}
        resetToFirstPage={vi.fn<VitestLooseMock>()}
      >
        {() => <div data-testid='queue-stub'>Queue list</div>}
      </CopyrightEmailReviewDetailPane>,
    )

    expect(screen.getByText('Queue list')).toBeVisible()
    expect(screen.getByText('Detail content')).toBeVisible()
  })
})
