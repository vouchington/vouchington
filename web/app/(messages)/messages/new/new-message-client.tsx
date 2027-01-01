'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRef, useState } from 'react'
import { ApiError } from '@vouchington/api-client'
import { useRouter } from 'next/navigation'
import { PageWithAside } from '@/components/page-with-aside'
import { Breadcrumbs } from '@/components/ui/breadcrumb'
import { PageHeader } from '@/components/shared/page-header'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'
import { RecipientPicker } from '@/components/messages/recipient-picker'
import {
  createDirectConversation,
  getActiveParticipants,
  sendDirectMessage,
} from '@/lib/api/client/messages'
import { useAddOnce } from '@/hooks/use-add-once'
import { useOptionalMessagesSidebar } from '@/lib/messages-sidebar-context'
import { useResolvedBreadcrumbs } from '@/lib/navigation/use-resolved-breadcrumbs'
import { isSignedOutError } from '@/lib/api/signed-out-error'
import onError from '@/lib/on-error'
import type { DirectConversation } from '@/types/messages'
import type { UserSearchResult } from '@/types/user'
import { useTranslations } from '@/lib/i18n/use-translations'

interface Props {
  currentUserId: string
}

export function NewMessageClient({ currentUserId }: Props) {
  const t = useTranslations()
  const router = useRouter()
  const sidebar = useOptionalMessagesSidebar()
  const breadcrumbItems = useResolvedBreadcrumbs({
    tail: [
      { name: t('extracted.components.navbar.messages_04d7b483'), path: '/messages' },
      {
        name: t('extracted.navigation.derivePageShortcuts.newMessage_8e51a80a'),
        path: '/messages/new',
      },
    ],
  })
  const [recipients, setRecipients] = useState<UserSearchResult[]>([])
  const [body, setBody] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [isSent, setIsSent] = useState(false)
  const createConversationOnce = useAddOnce(createDirectConversation)
  const sendMessageOnce = useAddOnce(
    ({ conversationId, text }: { conversationId: string; text: string }, key) =>
      sendDirectMessage(
        conversationId,
        text,
        key,
        recipients.map(r => r.id),
      ),
  )
  // A group create always makes a new group, so a retry after a failed send must reuse this one.
  const createdRef = useRef<{
    recipientIds: string
    conversation: DirectConversation
  } | null>(null)

  async function reviewRecipients(conversation: DirectConversation, conflict: ApiError) {
    try {
      const roster = await getActiveParticipants(conversation.id)
      const current = roster.flatMap(p =>
        p.user_id && p.user_id !== currentUserId
          ? [{ id: p.user_id, username: p.username, account_type: null }]
          : [],
      )
      createdRef.current = {
        conversation,
        recipientIds: current
          .map(user => user.id)
          .toSorted()
          .join(),
      }
      setRecipients(current)
      onError(conflict, {
        fallback: t('shared.requestError.participantChanged'),
        useServerMessage: false,
      })
    } catch (err) {
      onError(err, {
        fallback: t('shared.requestError.participantRefresh'),
        useServerMessage: isSignedOutError(err),
      })
    }
  }

  async function handleSubmit() {
    if (submitting || recipients.length === 0 || !body.trim()) return
    setSubmitting(true)
    const userIds = recipients.map(r => r.id)
    const recipientIds = userIds.toSorted().join()
    const created = createdRef.current
    let conversation = created?.recipientIds === recipientIds ? created.conversation : null
    try {
      if (!conversation) {
        conversation = (await createConversationOnce(userIds.toSorted())).conversation
        createdRef.current = { recipientIds, conversation }
      }
      const conversationId = conversation.id
      const text = body.trim()
      await sendMessageOnce({ conversationId, text })
      setIsSent(true)
      sidebar?.prependConversation({
        ...conversation,
        participant_usernames: recipients.flatMap(user => (user.username ? [user.username] : [])),
      })
      router.push(`/messages/${conversation.id}`)
    } catch (err) {
      if (conversation && err instanceof ApiError && err.status === 412) {
        await reviewRecipients(conversation, err)
        setSubmitting(false)
        return
      }
      onError(err, {
        fallback: conversation
          ? t('extracted.conversationid.conversationPageClient.failedToSendMessage_66b8e077')
          : t('extracted.new.newMessageClient.failedToCreateConversation_73dbb8f1'),
      })
      setSubmitting(false)
    }
  }

  return (
    <PageWithAside showFooter={false}>
      <div className='space-y-4'>
        <Breadcrumbs items={breadcrumbItems} />
        <PageHeader
          title={t('extracted.new.newMessageClient.newMessage_8e51a80a')}
          description={t('extracted.new.newMessageClient.startADirectOrGroupConversation_3a4b5c6d')}
        />
        <form
          data-pw='new-message-form'
          className='space-y-4'
          onSubmit={e => {
            e.preventDefault()
            void handleSubmit()
          }}
        >
          <div className='space-y-1'>
            <p className='text-sm font-medium'>{t('extracted.new.newMessageClient.to_f4b06ef6')}</p>
            <RecipientPicker
              recipients={recipients}
              onAdd={user => setRecipients(prev => [...prev, user])}
              onRemove={userId => setRecipients(prev => prev.filter(r => r.id !== userId))}
              excludeIds={[currentUserId]}
              disabled={submitting}
            />
          </div>
          <div className='space-y-1'>
            <Label htmlFor='new-message-body-input'>
              {t('extracted.new.newMessageClient.message_2f77668a')}
            </Label>
            <Textarea
              id='new-message-body-input'
              aria-label={t('extracted.new.newMessageClient.messageBody_7136799d')}
              placeholder={t('extracted.new.newMessageClient.writeAMessage_dc9f3f9f')}
              value={body}
              onChange={e => setBody(e.target.value)}
              disabled={submitting}
              data-pw='new-message-body-input'
            />
          </div>
          <UnsavedChangesGuard dirty={(body !== '' || recipients.length > 0) && !isSent} />
          <Button
            type='submit'
            disabled={submitting || recipients.length === 0 || !body.trim()}
            loading={submitting}
            data-pw='new-message-submit-button'
          >
            {t('extracted.new.newMessageClient.send_f6f4688f')}
          </Button>
        </form>
      </div>
    </PageWithAside>
  )
}
