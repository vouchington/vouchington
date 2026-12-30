import '@/test-helpers/next-navigation.mock-support'
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  issueCopyrightGuestCapability,
  listCopyrightGuestCapabilities,
  requestCopyrightGuestInformation,
  revokeCopyrightGuestCapability,
  type CopyrightGuestCapabilitiesPage,
} from '@/lib/api/client/copyright-guest'
import onError, { onSuccess } from '@/lib/on-error'

vi.mock(import('@/lib/on-error'), () => ({
  default: vi.fn<typeof onError>(),
  onSuccess: vi.fn<typeof onSuccess>(),
}))

vi.mock(import('@/lib/api/client/copyright-guest'), () => ({
  issueCopyrightGuestCapability: vi.fn<typeof issueCopyrightGuestCapability>(),
  listCopyrightGuestCapabilities: vi.fn<typeof listCopyrightGuestCapabilities>(),
  requestCopyrightGuestInformation: vi.fn<typeof requestCopyrightGuestInformation>(),
  revokeCopyrightGuestCapability: vi.fn<typeof revokeCopyrightGuestCapability>(),
}))

import { CopyrightStaffGuestCapability } from '../copyright-staff-guest-capability'

const mockIssue = vi.mocked(issueCopyrightGuestCapability)
const mockList = vi.mocked(listCopyrightGuestCapabilities)
const mockRequest = vi.mocked(requestCopyrightGuestInformation)
const noticeId = '00000000-0000-7000-8000-000000000830'
const capabilityId = '00000000-0000-7000-8000-000000000831'

function page(rows: CopyrightGuestCapabilitiesPage['copyright_guest_capabilities']) {
  return {
    copyright_guest_capabilities: rows,
    page_info: { has_next_page: false, start_cursor: null, end_cursor: null },
  }
}

describe('CopyrightStaffGuestCapability locking', () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockList.mockResolvedValue(page([]))
  })

  it('locks the expiry field while issuing and restores it with its value after failure', async () => {
    const deferred = Promise.withResolvers<never>()
    mockIssue.mockReturnValueOnce(deferred.promise)

    render(<CopyrightStaffGuestCapability noticeId={noticeId} />)
    await screen.findByText('No guest access issued.')

    const expires = screen.getByLabelText('Access expires')
    const issue = screen.getByRole('button', { name: 'Issue guest access' })

    fireEvent.change(expires, { target: { value: '2026-09-05T12:00' } })
    fireEvent.click(issue)

    await waitFor(() => expect(issue).toBeDisabled())
    expect(expires).toBeDisabled()

    await act(async () => deferred.reject(new Error('issue failed')))

    await waitFor(() => expect(expires).toBeEnabled())
    expect(expires).toHaveValue('2026-09-05T12:00')
  })

  it('locks expiry and information request fields while sending and restores them after failure', async () => {
    mockList.mockResolvedValue(
      page([
        {
          id: capabilityId,
          issued_at: '2026-08-30T12:00:00.000Z',
          issued_by_id: '00000000-0000-7000-8000-000000000834',
          issued_by_username: 'copyright-staff',
          expires_at: '2099-09-08T12:00:00.000Z',
          revoked_at: null,
        },
      ]),
    )
    const deferred = Promise.withResolvers<never>()
    mockRequest.mockReturnValueOnce(deferred.promise)

    render(<CopyrightStaffGuestCapability noticeId={noticeId} />)
    const expires = await screen.findByLabelText('Access expires')
    fireEvent.change(expires, { target: { value: '2026-09-05T12:00' } })

    const openRequest = await screen.findByRole('button', { name: 'Request information' })
    fireEvent.click(openRequest)

    const requestField = screen.getByLabelText('Information request')
    const send = screen.getByRole('button', { name: 'Send information request' })
    fireEvent.change(requestField, { target: { value: 'Need the original URL.' } })
    fireEvent.click(send)

    await waitFor(() => expect(send).toBeDisabled())
    expect(expires).toBeDisabled()
    expect(requestField).toBeDisabled()

    await act(async () => deferred.reject(new Error('request failed')))

    await waitFor(() => expect(requestField).toBeEnabled())
    expect(expires).toBeEnabled()
    expect(expires).toHaveValue('2026-09-05T12:00')
    expect(requestField).toHaveValue('Need the original URL.')
  })
})
