import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { reviewCopyrightAppeal } from '@/lib/api/client/copyright-notices'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { CopyrightStaffAppealReview } from './copyright-staff-case-appeal'

vi.mock(import('@/lib/api/client/copyright-notices'), async importOriginal => ({
  ...(await importOriginal()),
  reviewCopyrightAppeal: vi.fn<typeof reviewCopyrightAppeal>(),
}))

const mockReviewAppeal = vi.mocked(reviewCopyrightAppeal)

function AppealHarness() {
  const [pending, setPending] = useState(false)
  const busyCase = makeBusyUsStaffCase()
  return (
    <CopyrightStaffAppealReview
      appeal={busyCase.appeals[0]!}
      restrictions={busyCase.restrictions}
      pending={pending}
      canSubmit
      rationale='Reviewed the appeal evidence.'
      submit={action => {
        setPending(true)
        void action()
          .catch(() => undefined)
          .finally(() => setPending(false))
      }}
    />
  )
}

describe('CopyrightStaffAppealReview', () => {
  it('locks appeal outcome fields while saving and restores them with values after failure', async () => {
    const deferred = Promise.withResolvers<void>()
    mockReviewAppeal.mockReturnValueOnce(deferred.promise)

    render(<AppealHarness />)

    const firstOutcome = screen.getByRole('combobox', { name: 'Target 1 outcome' })
    const secondOutcome = screen.getByRole('combobox', { name: 'Target 2 outcome' })
    const submit = screen.getByRole('button', { name: 'Record target outcomes' })

    fireEvent.click(firstOutcome)
    fireEvent.click(screen.getByRole('option', { name: 'Reverse restriction' }))
    expect(firstOutcome).toHaveTextContent('Reverse restriction')
    expect(secondOutcome).toHaveTextContent('Keep restriction')

    fireEvent.click(submit)

    await waitFor(() => expect(submit).toBeDisabled())
    expect(firstOutcome).toBeDisabled()
    expect(secondOutcome).toBeDisabled()

    await act(async () => deferred.reject(new Error('Save failed')))

    await waitFor(() => expect(submit).toBeEnabled())
    expect(firstOutcome).toBeEnabled()
    expect(secondOutcome).toBeEnabled()
    expect(firstOutcome).toHaveTextContent('Reverse restriction')
    expect(secondOutcome).toHaveTextContent('Keep restriction')
  })
})
