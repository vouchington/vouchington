import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import {
  assessCopyrightLegalHold,
  resolveCopyrightLegalHold,
} from '@/lib/api/client/copyright-notices'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'
import { CopyrightStaffLegalHoldReview } from './copyright-staff-case-legal-hold'
import type { SubmitReview } from './copyright-staff-review-buttons'

vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  assessCopyrightLegalHold: vi.fn<typeof assessCopyrightLegalHold>(),
  resolveCopyrightLegalHold: vi.fn<typeof resolveCopyrightLegalHold>(),
}))

const mockAssessLegalHold = vi.mocked(assessCopyrightLegalHold)
const submit: SubmitReview = action => {
  void action()
}

const targets: CopyrightStaffQueueItem['targets'] = [
  {
    id: 'target-1',
    placement_key: 'image-placement:one',
    placement_revision: 1,
    image_id: 'image-1',
    surface: 'post-image',
    provenance: null,
    hosted_use_url: 'https://voucha.ai/discussion/one',
  },
  {
    id: 'target-2',
    placement_key: 'image-placement:two',
    placement_revision: 1,
    image_id: 'image-2',
    surface: 'post-image',
    provenance: null,
    hosted_use_url: 'https://voucha.ai/discussion/two',
  },
]

const hold: CopyrightStaffQueueItem['legal_holds'][number] = {
  submission_id: 'hold-1',
  received_at: '2026-09-01T00:00:00.000Z',
  statement: { filing: 'example' },
  guidance: null,
  assessment: null,
}

describe('CopyrightStaffLegalHoldReview', () => {
  it('clears hidden proceeding facts before recording no qualifying proceeding', async () => {
    mockAssessLegalHold.mockResolvedValue(undefined)
    render(
      <CopyrightStaffLegalHoldReview
        hold={hold}
        pending={false}
        rationale='The filing is not qualifying.'
        submit={submit}
        targets={targets}
      />,
    )

    fireEvent.click(screen.getByRole('combobox', { name: 'Proceeding' }))
    fireEvent.click(screen.getByRole('option', { name: 'Copyright Claims Board' }))
    fireEvent.click(screen.getByRole('combobox', { name: 'CCB filing kind' }))
    fireEvent.click(screen.getByRole('option', { name: 'Counterclaim' }))
    fireEvent.change(screen.getByLabelText('Proceeding commenced'), {
      target: { value: '2026-09-01T12:00' },
    })
    fireEvent.change(screen.getByLabelText('Designated agent received proof'), {
      target: { value: '2026-09-01T12:30' },
    })
    fireEvent.click(screen.getByRole('combobox', { name: 'Proceeding' }))
    fireEvent.click(screen.getByRole('option', { name: 'No qualifying proceeding' }))

    expect(screen.queryByLabelText('Proceeding commenced')).not.toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Record assessment' }))

    await waitFor(() => {
      expect(mockAssessLegalHold).toHaveBeenCalledWith('hold-1', {
        rationale: 'The filing is not qualifying.',
        is_from_original_claimant: false,
        proceeding_kind: null,
        ccb_claim_kind: null,
        commenced_at: null,
        received_by_designated_agent_at: null,
        is_same_material: false,
        target_ids: ['target-1', 'target-2'],
      })
    })
  })

  it('locks legal hold fields while saving and restores them with values after failure', async () => {
    const deferred = Promise.withResolvers<void>()
    mockAssessLegalHold.mockReturnValueOnce(deferred.promise)
    function PendingLegalHold() {
      const [pending, setPending] = useState(false)
      return (
        <CopyrightStaffLegalHoldReview
          hold={hold}
          pending={pending}
          rationale='Reviewed the court filing.'
          targets={targets}
          submit={action => {
            setPending(true)
            void action()
              .catch(() => undefined)
              .finally(() => setPending(false))
          }}
        />
      )
    }
    render(<PendingLegalHold />)

    const proceeding = screen.getByRole('combobox', { name: 'Proceeding' })
    fireEvent.click(proceeding)
    fireEvent.click(screen.getByRole('option', { name: 'Copyright Claims Board' }))
    const ccbKind = screen.getByRole('combobox', { name: 'CCB filing kind' })
    fireEvent.click(ccbKind)
    fireEvent.click(screen.getByRole('option', { name: 'Counterclaim' }))
    const originalClaimant = screen.getByLabelText(
      'Filing came from the person who submitted the notice, or their authorised agent',
    )
    const sameMaterial = screen.getByLabelText('Filing covers the same material')
    const commencedAt = screen.getByLabelText('Proceeding commenced')
    const receivedAt = screen.getByLabelText('Designated agent received proof')
    const targetOne = screen.getByLabelText(/Target 1:/)
    const targetTwo = screen.getByLabelText(/Target 2:/)

    fireEvent.click(originalClaimant)
    fireEvent.click(sameMaterial)
    fireEvent.change(commencedAt, { target: { value: '2026-07-01T12:00' } })
    fireEvent.change(receivedAt, { target: { value: '2026-07-01T12:30' } })
    fireEvent.click(targetTwo)

    const record = screen.getByRole('button', { name: 'Record assessment' })
    fireEvent.click(record)
    await waitFor(() => expect(record).toBeDisabled())
    for (const control of [
      proceeding,
      ccbKind,
      originalClaimant,
      sameMaterial,
      commencedAt,
      receivedAt,
      targetOne,
      targetTwo,
    ]) {
      expect(control).toBeDisabled()
    }

    await act(async () => deferred.reject(new Error('Save failed')))
    await waitFor(() => expect(record).toBeEnabled())
    for (const control of [
      proceeding,
      ccbKind,
      originalClaimant,
      sameMaterial,
      commencedAt,
      receivedAt,
      targetOne,
      targetTwo,
    ]) {
      expect(control).toBeEnabled()
    }
    expect(proceeding).toHaveTextContent('Copyright Claims Board')
    expect(ccbKind).toHaveTextContent('Counterclaim')
    expect(originalClaimant).toBeChecked()
    expect(sameMaterial).toBeChecked()
    expect(commencedAt).toHaveValue('2026-07-01T12:00')
    expect(receivedAt).toHaveValue('2026-07-01T12:30')
    expect(targetOne).toBeChecked()
    expect(targetTwo).not.toBeChecked()
  })

  it.each(['Federal court', 'Copyright Claims Board'])(
    'requires dates for %s proceedings',
    proceeding => {
      render(
        <CopyrightStaffLegalHoldReview
          hold={hold}
          pending={false}
          rationale='The filing qualifies.'
          submit={submit}
          targets={targets}
        />,
      )
      fireEvent.click(screen.getByRole('combobox', { name: 'Proceeding' }))
      fireEvent.click(screen.getByRole('option', { name: proceeding }))

      expect(screen.getByRole('button', { name: 'Record assessment' })).toBeDisabled()
    },
  )
})
