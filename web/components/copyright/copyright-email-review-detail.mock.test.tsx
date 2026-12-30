import '@/test-helpers/next-navigation.mock-support'
import { ApiError } from '@vouchington/api-client'
import { act, configure, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  copyrightEmailIntakesClientMock as intakesClient,
  copyrightNoticeTargetsClientMock as targetsClient,
} from '@/test-helpers/components/copyright/copyright-email-client-mocks'
import {
  getCopyrightEmailQueueButton,
  copyrightEmailIntakeId as intakeId,
  makeCopyrightEmailIntake as makeIntake,
  makeCopyrightEmailQueuePage as makeQueuePage,
  makeMatchedCopyrightEmailIntake as makeMatchedIntake,
  makeMatchedCopyrightEmailQueueItem as makeMatchedQueueItem,
} from '@/test-helpers/components/copyright/copyright-email-review'
import { CopyrightEmailReview } from './copyright-email-review'

configure({ testIdAttribute: 'data-pw' })

vi.mock(import('@/lib/api/client/copyright-email-intakes'), () => intakesClient)
vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  ...targetsClient,
}))

const mockApprove = intakesClient.approveCopyrightEmailIntake
const mockAdmitCorrespondence = intakesClient.admitCopyrightEmailCorrespondence
const mockGet = intakesClient.getCopyrightEmailIntake
const mockList = intakesClient.listCopyrightEmailIntakes
const mockResolveTargets = targetsClient.resolveCopyrightNoticeTargets

async function openIntake() {
  await waitFor(() => expect(getCopyrightEmailQueueButton(intakeId)).not.toBeNull())
  fireEvent.click(getCopyrightEmailQueueButton(intakeId)!)
  await screen.findByLabelText('Review rationale')
}

function fill(label: string | RegExp, value: string) {
  const input = screen.getByLabelText(label)
  fireEvent.change(input, { target: { value } })
  return input
}

function check(label: string | RegExp) {
  const input = screen.getByLabelText(label)
  fireEvent.click(input)
  return input
}

describe('CopyrightEmailReviewDetail locking', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockList.mockResolvedValue(makeQueuePage())
    mockResolveTargets.mockResolvedValue([
      {
        surface: 'post-image',
        post_id: '019f0000-0000-7000-8000-000000000003',
        image_id: '019f0000-0000-7000-8000-000000000004',
        target_url: 'https://voucha.ai/discussion/example',
        order_index: 0,
        caption: 'Claimed image',
      },
    ])
  })

  it('locks initial intake review fields while approving and restores values after failure', async () => {
    mockGet.mockResolvedValue({
      copyright_email_intake: makeIntake(intakeId, {
        recommendation: null,
        parsed_email: null,
        linked_notice: null,
      }),
    })
    const deferred = Promise.withResolvers<void>()
    mockApprove.mockReturnValueOnce(deferred.promise)

    render(<CopyrightEmailReview data={makeQueuePage()} />)
    await openIntake()

    const claimantName = fill('Claimant name', 'Claimant')
    const claimantContact = fill('Claimant contact information', '123 Main St')
    const claimantEmail = fill('Claimant email', 'tests+51c2846f@voucha.ai')
    const workDescription = fill('Copyrighted work description', 'My photo')
    const signature = fill('Electronic signature', 'Claimant')
    const targetUrl = fill('Hosted use URL 1', 'https://voucha.ai/discussion/example')
    const hostedImage = await screen.findByLabelText('Hosted image 1: Claimed image')
    fireEvent.click(hostedImage)
    const addImage = screen.getByRole('button', { name: 'Add hosted image' })
    const goodFaith = check(/good-faith belief/i)
    const authority = check(/penalty of perjury/i)
    const rationale = fill('Review rationale', 'Verified manually.')
    const fallbackReason = fill('Manual fallback reason', 'No recommendation available.')
    const infoMessage = fill('Information request message', 'Draft request message.')
    const replyAddress = fill('Reply address', 'tests+6d1f3a90@voucha.ai')
    const noticeSearch = screen.getByLabelText('Find existing copyright notice')
    const approve = screen.getByRole('button', { name: 'Approve structured intake' })

    fireEvent.click(approve)

    const fields = [
      claimantName,
      claimantContact,
      claimantEmail,
      workDescription,
      signature,
      targetUrl,
      hostedImage,
      addImage,
      goodFaith,
      authority,
      rationale,
      fallbackReason,
      infoMessage,
      replyAddress,
      noticeSearch,
    ]
    await waitFor(() => expect(approve).toBeDisabled())
    for (const field of fields) expect(field).toBeDisabled()

    await act(async () => deferred.reject(new ApiError('Save failed', 500)))

    await waitFor(() => expect(rationale).toBeEnabled())
    for (const field of fields) expect(field).toBeEnabled()
    expect(claimantName).toHaveValue('Claimant')
    expect(claimantContact).toHaveValue('123 Main St')
    expect(claimantEmail).toHaveValue('tests+51c2846f@voucha.ai')
    expect(workDescription).toHaveValue('My photo')
    expect(signature).toHaveValue('Claimant')
    expect(targetUrl).toHaveValue('https://voucha.ai/discussion/example')
    expect(hostedImage).toBeChecked()
    expect(goodFaith).toBeChecked()
    expect(authority).toBeChecked()
    expect(rationale).toHaveValue('Verified manually.')
    expect(fallbackReason).toHaveValue('No recommendation available.')
    expect(infoMessage).toHaveValue('Draft request message.')
    expect(replyAddress).toHaveValue('tests+6d1f3a90@voucha.ai')
  })

  it('locks matched correspondence fields while admitting and restores values after failure', async () => {
    mockList.mockResolvedValue(makeQueuePage([makeMatchedQueueItem()]))
    mockGet.mockResolvedValue({ copyright_email_intake: makeMatchedIntake() })
    const deferred = Promise.withResolvers<void>()
    mockAdmitCorrespondence.mockReturnValueOnce(deferred.promise)

    render(<CopyrightEmailReview data={makeQueuePage([makeMatchedQueueItem()])} />)
    await openIntake()

    const classification = screen.getByRole('combobox', { name: 'Classification' })
    fireEvent.click(classification)
    fireEvent.click(screen.getByRole('option', { name: 'Counter-notice' }))

    const name = fill('Counter-notice name', 'Poster')
    const address = fill('Counter-notice address', '456 Oak St')
    const telephone = fill('Counter-notice telephone', '555-0100')
    const signature = fill('Counter-notice electronic signature', 'Poster')
    const jurisdiction = check('Consent to federal jurisdiction')
    const service = check('Consent to service of process')
    const perjury = check(/penalty of perjury/i)
    const targetCheckbox = check('post-image:example')
    const rationale = fill('Review rationale', 'Verified counter-notice.')
    const admit = screen.getByRole('button', { name: 'Admit correspondence' })

    fireEvent.click(admit)

    const fields = [
      classification,
      name,
      address,
      telephone,
      signature,
      jurisdiction,
      service,
      perjury,
      targetCheckbox,
      rationale,
    ]
    await waitFor(() => expect(admit).toBeDisabled())
    for (const field of fields) expect(field).toBeDisabled()

    await act(async () => deferred.reject(new ApiError('Admit failed', 500)))

    await waitFor(() => expect(rationale).toBeEnabled())
    for (const field of fields) expect(field).toBeEnabled()
    expect(name).toHaveValue('Poster')
    expect(address).toHaveValue('456 Oak St')
    expect(telephone).toHaveValue('555-0100')
    expect(signature).toHaveValue('Poster')
    expect(jurisdiction).toBeChecked()
    expect(service).toBeChecked()
    expect(perjury).toBeChecked()
    expect(targetCheckbox).toBeChecked()
    expect(rationale).toHaveValue('Verified counter-notice.')
  })
})
