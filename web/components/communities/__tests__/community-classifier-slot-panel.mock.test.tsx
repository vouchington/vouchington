import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { CommunityClassifierSlot } from '@/types/api-responses'
import { CommunityClassifierSlotPanel } from '../community-classifier-slot-panel'

const { refresh, claim, release, success, failure } = vi.hoisted(() => ({
  refresh: vi.fn<VitestLooseMock>(),
  claim: vi.fn<VitestLooseMock>(),
  release: vi.fn<VitestLooseMock>(),
  success: vi.fn<VitestLooseMock>(),
  failure: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ refresh }),
    }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/api/client/community-automod'), () => ({
  claimCommunityClassifierSlot: claim,
  releaseCommunityClassifierSlot: release,
}))
vi.mock(import('@/lib/on-error'), () => ({ default: failure, onSuccess: success }))

function panel(fields: Partial<CommunityClassifierSlot>) {
  const slot: CommunityClassifierSlot = {
    active: false,
    owned: false,
    used: 0,
    limit: 2,
    can_claim: false,
    can_move: false,
    can_release: false,
    blocked_reason: null,
    move_sources: [],
    ...fields,
  }
  render(
    <CommunityClassifierSlotPanel
      slug='books'
      slot={slot}
    />,
  )
}

describe('Community classifier slot', () => {
  beforeEach(() => vi.clearAllMocks())

  it('claims a slot and refreshes permissions', async () => {
    panel({ can_claim: true })
    fireEvent.click(screen.getByRole('button', { name: 'Use a slot' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(claim).toHaveBeenCalledWith('books')
    expect(success).toHaveBeenCalledWith('Slot assigned')
  })

  it('moves a selected slot in one request when the moderator is at the limit', async () => {
    panel({
      used: 2,
      can_move: true,
      blocked_reason: 'limit_reached',
      move_sources: [
        { name: 'Travel', slug: 'travel' },
        { name: 'Music', slug: 'music' },
      ],
    })
    expect(screen.getByText('All your slots are in use.')).toBeVisible()
    expect(
      screen.getByText('Community classifiers are paused until a moderator assigns a slot.'),
    ).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Use a slot' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Move slot here from music' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(claim).toHaveBeenCalledWith('books', 'music')
    expect(release).not.toHaveBeenCalled()
  })

  it('releases the viewer’s slot', async () => {
    panel({ active: true, owned: true, used: 1, can_release: true })
    fireEvent.click(screen.getByRole('button', { name: 'Release my slot' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(release).toHaveBeenCalledWith('books')
    expect(success).toHaveBeenCalledWith('Slot released')
  })

  it('explains a paused slot after a downgrade and keeps both release and move available', () => {
    panel({
      owned: true,
      used: 2,
      can_release: true,
      can_move: true,
      blocked_reason: 'limit_reached',
      move_sources: [
        { name: 'Travel', slug: 'travel' },
        { name: 'Music', slug: 'music' },
      ],
    })
    expect(
      screen.getByText(
        'You already have a slot here. It’s paused. Free up enough slots or upgrade your plan to resume.',
      ),
    ).toBeVisible()
    expect(screen.queryByText(/until a moderator assigns a slot/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Release my slot' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Move slot here from music' })).toBeEnabled()
  })

  it('explains why an expired slot is paused and lets the owner release it', () => {
    panel({ owned: true, can_release: true, limit: 0, blocked_reason: 'membership_required' })
    expect(
      screen.getByText(
        'Community classifiers are paused because your current plan does not cover this slot.',
      ),
    ).toBeVisible()
    expect(screen.queryByText(/until a moderator assigns a slot/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Release my slot' })).toBeEnabled()
    expect(screen.queryByRole('button', { name: /Move slot here/ })).toBeNull()
    expect(screen.queryByText('Releasing your slot pauses classifiers here.')).toBeNull()
  })

  it('explains membership requirements without offering an action', () => {
    panel({ limit: 0, blocked_reason: 'membership_required' })
    expect(screen.getByText('You need Plus or Pro to assign a slot.')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('explains why a second moderator cannot assign another slot', () => {
    panel({ active: true, blocked_reason: 'already_active' })
    expect(screen.getByText(/Another moderator has already assigned a slot/)).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('reports a failed claim and refreshes stale permissions', async () => {
    const error = new Error('Slot already in use')
    claim.mockRejectedValueOnce(error)
    panel({ can_claim: true })
    fireEvent.click(screen.getByRole('button', { name: 'Use a slot' }))
    await waitFor(() => expect(refresh).toHaveBeenCalledOnce())
    expect(failure).toHaveBeenCalledWith(error, {
      displayMessageByCode: {
        CLASSIFIER_SLOT_PAUSED:
          'You already have a slot here. It’s paused. Free up enough slots or upgrade your plan to resume.',
      },
      fallback: 'Could not update the classifier slot.',
    })
    expect(success).not.toHaveBeenCalled()
  })
})
