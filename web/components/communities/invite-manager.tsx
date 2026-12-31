'use client'

import { ApiError } from '@vouchington/api-client'
import { useActionFocus } from '@vouchington/react-focus'
import { useLoadingIds } from '@/hooks/use-loading-ids'
import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { EmptyState } from '@/components/shared/empty-state'
import { InfiniteScroll } from '@/components/shared/infinite-scroll'
import { Button } from '@/components/ui/button'
import { InviteItem } from './invite-item'
import { InviteCodeNotice } from './invite-code-notice'
import { InviteRecipientFields } from './invite-recipient-fields'
import { usePaginatedList } from '@/hooks/use-paginated-list'
import { getPaginatedPage, sendInvite, revokeInvite } from '@/lib/api/client'
import onError from '@/lib/on-error'
import { mergePageResultsById, mergeRecords } from '@ts-shared/utils/collections'
import type { CommunityInvite } from '@/types/api-responses'
import type { CommunityInvitesResponseBody } from '@/types/api-responses/community-applications'
import { useTranslations } from '@/lib/i18n/use-translations'

interface InviteManagerProps {
  data: CommunityInvitesResponseBody
  communitySlug: string
  onInviteCreated?: (invite: CommunityInvite) => void
}

export function InviteManager({ data, communitySlug, onInviteCreated }: InviteManagerProps) {
  const t = useTranslations()
  const { refresh } = useRouter()
  const endpoint = `/api/v1/communities/${encodeURIComponent(communitySlug)}/invites`
  const pagination = usePaginatedList(data, endpoint, {})
  const { pages, refreshLoadedPages, loadMore: handleLoadMore } = pagination
  const results = mergePageResultsById(pages)
  const users = mergeRecords(pages, page => page.users)
  const communityInvites = mergeRecords(pages, page => page.community_invites)
  const { loadingIds, addLoadingId, removeLoadingId } = useLoadingIds()
  const { listFocus, runAction } = useActionFocus()
  const [error, setError] = useState<string | null>(null)
  const [recipient, setRecipient] = useState({ email: '', username: '' })
  const { email, username } = recipient
  const [sendLoading, setSendLoading] = useState(false)
  const [createdInvite, setCreatedInvite] = useState<{ id: string; code: string } | null>(null)
  const [decisions, setDecisions] = useState<Record<string, 'revoked' | 'unavailable'>>({})

  const invites = results.flatMap(result => {
    const invite = communityInvites[result.id]
    return invite ? [invite] : []
  })

  async function handleSendInvite(e: React.SubmitEvent<HTMLFormElement>) {
    e.preventDefault()
    setError(null)
    setCreatedInvite(null)
    setSendLoading(true)
    try {
      const created = await sendInvite(communitySlug, {
        email: email || undefined,
        username: username || undefined,
      })
      const { code, ...invite } = created.community_invite
      setCreatedInvite({
        id: invite.id,
        code: username ? new URL(`/communities/invite/${code}`, window.location.origin).href : code,
      })
      onInviteCreated?.(invite)
      setRecipient({ email: '', username: '' })
      refresh()
    } catch (err) {
      setError(
        onError(err, {
          fallback: t('extracted.communities.inviteManager.failedToSendInvite_f14597da'),
          display: 'inline',
        }),
      )
    } finally {
      setSendLoading(false)
    }
  }

  async function handleRevoke(inviteId: string) {
    setError(null)
    addLoadingId(inviteId)
    try {
      await revokeInvite(communitySlug, inviteId)
      setDecisions(current => ({ ...current, [inviteId]: 'revoked' }))
    } catch (err) {
      // This DELETE returns 422 when the invitation has already been used or revoked.
      const decided = err instanceof ApiError && err.status === 422
      setError(
        onError(err, {
          fallback: decided
            ? t('shared.membership.invitationUnavailable')
            : t('extracted.communities.inviteManager.failedToRevokeInvite_ac674f0b'),
          useServerMessage: !decided,
          display: 'inline',
        }),
      )
      if (!decided) return
      setDecisions(current => ({ ...current, [inviteId]: 'unavailable' }))
    } finally {
      removeLoadingId(inviteId)
    }
    setCreatedInvite(current => (current?.id === inviteId ? null : current))
    refresh()
    if (pages.length > 1) {
      await refreshLoadedPages(() => getPaginatedPage<CommunityInvitesResponseBody>(endpoint, {}))
    }
  }

  return (
    <div className='space-y-8'>
      <div className='rounded-md border bg-card p-6'>
        <h2 className='mb-4 text-lg font-semibold'>
          {t('extracted.communities.inviteManager.sendInvite_c1ad5dcf')}
        </h2>
        {error && (
          <div
            role='alert'
            className='mb-4 rounded-md bg-destructive/10 p-3 text-sm text-destructive'
          >
            {error}
          </div>
        )}
        {createdInvite && (
          <InviteCodeNotice
            code={createdInvite.code}
            onDismiss={() => setCreatedInvite(null)}
          />
        )}
        <form
          onSubmit={handleSendInvite}
          className='space-y-4'
        >
          <InviteRecipientFields
            email={email}
            username={username}
            disabled={sendLoading}
            onChange={setRecipient}
          />
          <Button
            type='submit'
            loading={sendLoading}
            disabled={sendLoading || (!email && !username)}
            data-pw='community-invites-send-button'
          >
            {sendLoading
              ? t('extracted.communities.inviteManager.sending_286a3af7')
              : t('extracted.communities.inviteManager.sendInvite_c1ad5dcf')}
          </Button>
        </form>
      </div>

      <div>
        <h2 className='mb-4 text-lg font-semibold'>
          {t('extracted.communities.inviteManager.existingInvites_cd3b70b6')}
        </h2>
        <InfiniteScroll
          hasNextPage={pagination.hasNextPage}
          endCursor={pagination.endCursor}
          onLoadMore={handleLoadMore}
          loadingMore={pagination.loadingMore}
          fetchError={pagination.fetchError}
          clearError={pagination.clearError}
          resetKey={pagination.resetKey}
          itemCount={invites.length}
          emptyState={
            <EmptyState
              icon='inbox'
              title={t('extracted.communities.inviteManager.noInvitesSentYet_a4946f76')}
              description={t(
                'extracted.communities.inviteManager.useTheFormAboveToInvite_59a67720',
              )}
              className='rounded-md border bg-card p-4'
            />
          }
        >
          <div
            ref={listFocus}
            className='space-y-3'
          >
            {invites.map(invite => (
              <InviteItem
                key={invite.id}
                invite={invite}
                recipient={invite.invited_user_id ? users[invite.invited_user_id] : undefined}
                loading={loadingIds.has(invite.id)}
                decision={decisions[invite.id]}
                onRevoke={id => {
                  void runAction(id, 'revoke', () => handleRevoke(id))
                }}
              />
            ))}
          </div>
        </InfiniteScroll>
      </div>
    </div>
  )
}
