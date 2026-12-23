import { render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { describe, expect, it } from 'vitest'
import { makeHouseholdInvitation } from '@/test-helpers/api-responses/household-invitations'
import type { HouseholdSection } from '@/types/my'
import { HouseholdInvitationsView } from '../household-invitations-view'
import { HouseholdSectionView } from '../household-section'
import { IdentityProfileImageSection } from '../identity-profile-image-section'

const noop = () => undefined
const first = makeHouseholdInvitation({ id: '00000000-0000-7000-8000-000000000302' })
const second = makeHouseholdInvitation({ id: '00000000-0000-7000-8000-000000000301' })

function Invitations(props: Partial<ComponentProps<typeof HouseholdInvitationsView>>) {
  return (
    <HouseholdInvitationsView
      kind='received'
      invitations={[]}
      pending={false}
      resolvingId={null}
      loadError={false}
      hasMore={false}
      loadingMore={false}
      pageError={false}
      selectedUserId={null}
      relationship=''
      onSelectUser={noop}
      onRelationshipChange={noop}
      onInvite={noop}
      onResolve={noop}
      onRetry={noop}
      onLoadMore={noop}
      {...props}
    />
  )
}

function Members({
  section,
  retrying = false,
}: {
  section: Partial<HouseholdSection>
  retrying?: boolean
}) {
  return (
    <HouseholdSectionView
      confirmingKey={null}
      onCancelRemove={noop}
      onConfirmRemove={noop}
      onFinancialAccessChange={noop}
      onRequestRemove={noop}
      onRetry={noop}
      pagination={{ hasNextPage: false, endCursor: null, onLoadMore: async () => undefined }}
      retrying={retrying}
      section={{ household: { id: 'household' }, memberships: [], ...section } as HouseholdSection}
      sharedCount={1}
      sharedIndex={1}
    />
  )
}

function ProfileImage({ imageId, loading }: { imageId: string | null; loading: boolean }) {
  return (
    <IdentityProfileImageSection
      handleImageUploadEnd={noop}
      handleImageUploadStart={noop}
      handleImageUploaded={async () => undefined}
      handleRemoveImage={async () => undefined}
      imageLoading={loading}
      profileImageId={imageId}
      username='focus-reader'
    />
  )
}

describe('keyboard focus after the pressed button is gone', () => {
  it('moves to the first new invitation after the last page has loaded', () => {
    const { rerender } = render(
      <Invitations
        invitations={[first]}
        hasMore
      />,
    )
    screen.getByRole('button', { name: 'Load more invitations' }).focus()
    rerender(
      <Invitations
        invitations={[first]}
        hasMore
        loadingMore
      />,
    )
    rerender(<Invitations invitations={[first, second]} />)
    expect(screen.getAllByRole('listitem')[1]).toHaveFocus()
  })

  it('moves to the last invitation when the last page brought nothing new', () => {
    const { rerender } = render(
      <Invitations
        invitations={[first, second]}
        hasMore
      />,
    )
    screen.getByRole('button', { name: 'Load more invitations' }).focus()
    rerender(
      <Invitations
        invitations={[first, second]}
        hasMore
        loadingMore
      />,
    )
    rerender(<Invitations invitations={[first, second]} />)
    expect(screen.getAllByRole('listitem')[1]).toHaveFocus()
  })

  it('moves to the loaded invitations, or to the empty message, after a retry', () => {
    const { rerender } = render(<Invitations loadError />)
    screen.getByRole('button', { name: 'Retry' }).focus()
    rerender(
      <Invitations
        loadError
        pending
      />,
    )
    rerender(<Invitations invitations={[first]} />)
    expect(screen.getByRole('listitem')).toHaveFocus()

    rerender(<Invitations loadError />)
    screen.getByRole('button', { name: 'Retry' }).focus()
    rerender(
      <Invitations
        loadError
        pending
      />,
    )
    rerender(<Invitations />)
    expect(screen.getByText('No pending invitations.')).toHaveFocus()
  })

  it('moves to the member after a retry, not to the button that allows financial access', () => {
    const { rerender } = render(<Members section={{ membershipLoadError: true }} />)
    screen.getByRole('button', { name: 'Retry' }).focus()
    rerender(
      <Members
        section={{ membershipLoadError: true }}
        retrying
      />,
    )
    const memberships = [
      { id: 'member', individual: { username: 'focus-member' }, financial_access_granted: false },
    ]
    rerender(<Members section={{ memberships } as Partial<HouseholdSection>} />)
    expect(screen.getByRole('button', { name: 'Allow access' })).toBeInTheDocument()
    expect(screen.getByRole('listitem')).toHaveFocus()
  })

  it('moves to the upload button once the profile image is removed', () => {
    const { rerender } = render(
      <ProfileImage
        imageId='image'
        loading={false}
      />,
    )
    screen.getByRole('button', { name: 'Remove image' }).focus()
    rerender(
      <ProfileImage
        imageId='image'
        loading
      />,
    )
    rerender(
      <ProfileImage
        imageId={null}
        loading
      />,
    )
    expect(document.body).toHaveFocus()
    rerender(
      <ProfileImage
        imageId={null}
        loading={false}
      />,
    )
    expect(screen.getByRole('button', { name: /upload/i })).toHaveFocus()
  })

  it('leaves the focus alone when the reader has moved on', () => {
    const { rerender } = render(
      <>
        <Invitations loadError />
        <input aria-label='Elsewhere' />
      </>,
    )
    screen.getByRole('button', { name: 'Retry' }).focus()
    screen.getByLabelText('Elsewhere').focus()
    rerender(
      <>
        <Invitations invitations={[first]} />
        <input aria-label='Elsewhere' />
      </>,
    )
    expect(screen.getByLabelText('Elsewhere')).toHaveFocus()
  })
})
