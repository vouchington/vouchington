import { act, fireEvent, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import {
  listCopyrightGuestCapabilities,
  requestCopyrightGuestInformation,
} from '@/lib/api/client/copyright-guest'
import { listCopyrightReviewQueue } from '@/lib/api/client/copyright-notices'
import { copyrightEmailIntakesClientMock as intakesClient } from '@/test-helpers/components/copyright/copyright-email-client-mocks'
import {
  makeCopyrightEmailIntake,
  makeCopyrightEmailQueuePage,
} from '@/test-helpers/components/copyright/copyright-email-review'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { CopyrightStaffGuestCapability } from '../copyright-staff-guest-capability'
import { CopyrightStaffQueue } from '../copyright-staff-queue'
import { CopyrightEmailLegalProcessAction } from '../copyright-email-legal-process-action'
import type { SubmitReview } from '../copyright-staff-review-buttons'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/api/client/copyright-email-intakes'), () => intakesClient)
vi.mock(import('@/lib/api/client/copyright-guest'), () => ({
  issueCopyrightGuestCapability: vi.fn<VitestLooseMock>(),
  listCopyrightGuestCapabilities: vi.fn<VitestLooseMock>(),
  requestCopyrightGuestInformation: vi.fn<VitestLooseMock>(),
  revokeCopyrightGuestCapability: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  listCopyrightReviewQueue: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('../copyright-staff-guest-capability-rows'), () => ({
  CopyrightGuestCapabilityRows: ({ onRequest }: { onRequest: (id: string) => void }) => (
    <button
      data-testid='ask'
      type='button'
      onClick={() => onRequest('capability-1')}
    >
      Ask claimant
    </button>
  ),
}))
vi.mock(import('../copyright-staff-case'), () => ({
  CopyrightStaffCase: ({ submit }: { submit: SubmitReview }) => (
    <button
      data-testid='decide'
      type='button'
      onClick={() => submit(async () => undefined, 'Done')}
    >
      Decide
    </button>
  ),
}))

const emptyPage = {
  copyright_notices: [],
  page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
}
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }))

describe('copyright staff forms with unsent text', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(listCopyrightReviewQueue).mockResolvedValue(emptyPage as never)
    vi.mocked(listCopyrightGuestCapabilities).mockResolvedValue({
      copyright_guest_capabilities: [],
      page_info: emptyPage.page_info,
    } as never)
    vi.mocked(requestCopyrightGuestInformation).mockResolvedValue({} as never)
    intakesClient.listCopyrightEmailIntakes.mockResolvedValue(makeCopyrightEmailQueuePage([]))
  })

  it('asks about a guest information request until it is sent', async () => {
    renderWithSiteLink(<CopyrightStaffGuestCapability noticeId='notice-1' />)
    click('Ask claimant')
    typeInto('Information request', 'Which work?')
    expect(asksThenStays()).toBe(true)
    typeInto('Information request', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Information request', 'Which work?')
    click('Send information request')
    await waitFor(() => expect(screen.queryByLabelText('Information request')).toBeNull())
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a queue rationale until the decision is recorded', async () => {
    renderWithSiteLink(
      <CopyrightStaffQueue data={{ ...emptyPage, copyright_notices: [makeBusyUsStaffCase()] }} />,
    )
    typeInto('Review rationale', 'Verified')
    expect(asksThenStays()).toBe(true)
    typeInto('Review rationale', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Review rationale', 'Verified')
    await act(async () => {
      click('Decide')
    })
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a legal process reason until it is recorded or cancelled', async () => {
    const intake = makeCopyrightEmailIntake()
    intakesClient.recordCopyrightEmailIntakeLegalProcess.mockResolvedValue({} as never)
    renderWithSiteLink(
      <CopyrightEmailLegalProcessAction
        detail={{ id: intake.id, review_path: 'initial' }}
        disabled={false}
        onRecorded={() => undefined}
      />,
    )
    click('Record as legal process')
    typeInto('Legal process reason', 'Subpoena')
    expect(asksThenStays()).toBe(true)
    click('Cancel')
    expect(asksThenStays()).toBe(false)
  })
})
