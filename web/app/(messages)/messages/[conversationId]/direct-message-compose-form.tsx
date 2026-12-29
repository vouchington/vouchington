'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@vouchington/api-client'
import { isSignedOutError } from '@/lib/api/signed-out-error'
import { getActiveParticipants, sendDirectMessage } from '@/lib/api/client/messages'
import { useAddOnce } from '@/hooks/use-add-once'
import onError from '@/lib/on-error'
import type { DirectMessage, DirectMessageParticipant } from '@/types/messages'
import { useTranslations } from '@/lib/i18n/use-translations'

export function DirectMessageComposeForm({
  onSent,
  conversationId,
  currentUserId,
  setMessages,
  recipientIds,
  onParticipantsChange,
}: {
  onSent: () => Promise<void>
  conversationId: string
  currentUserId: string
  recipientIds: string[]
  onParticipantsChange: (participants: DirectMessageParticipant[]) => void
  setMessages: Dispatch<SetStateAction<DirectMessage[]>>
}) {
  const t = useTranslations()
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<'idle' | 'sending' | 'refreshing'>('idle')
  const sending = phase !== 'idle'
  const sendMessageOnce = useAddOnce((body: string, key) =>
    sendDirectMessage(conversationId, body, key, recipientIds),
  )
  const inputRef = useRef<HTMLTextAreaElement>(null)

  async function reviewRecipients(conflict: ApiError) {
    try {
      onParticipantsChange(await getActiveParticipants(conversationId))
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

  async function handleSend() {
    const trimmed = text.trim()
    if (!trimmed || sending) return

    const optimistic: DirectMessage = {
      id: `optimistic-${Date.now()}`,
      conversation_id: conversationId,
      body_text: trimmed,
      created_by_id: currentUserId,
      created_at: new Date().toISOString(),
    }

    setMessages(prev => [...prev, optimistic])
    setText('')
    setPhase('sending')
    // An empty form disables the Send button, which would drop the keyboard focus.
    inputRef.current?.focus()
    try {
      const result = await sendMessageOnce(trimmed)
      setPhase('refreshing')
      setMessages(prev =>
        prev.map(message =>
          message.id === optimistic.id
            ? {
                id: result.message.id,
                conversation_id: result.message.conversation_id,
                body_text: result.message.body_text,
                created_by_id: currentUserId,
                created_at: result.message.created_at,
              }
            : message,
        ),
      )
      await onSent()
    } catch (err) {
      setMessages(prev => prev.filter(message => message.id !== optimistic.id))
      setText(text)
      if (err instanceof ApiError && err.status === 412) {
        await reviewRecipients(err)
        return
      }
      onError(err, {
        fallback: t('extracted.conversationid.conversationPageClient.failedToSendMessage_66b8e077'),
      })
    } finally {
      setPhase('idle')
    }
  }

  return (
    <form
      className='flex flex-col gap-2'
      onSubmit={event => {
        event.preventDefault()
        void handleSend()
      }}
    >
      <Textarea
        ref={inputRef}
        aria-label={t('extracted.conversationid.conversationPageClient.directMessage_cd3e1605')}
        placeholder={t('extracted.conversationid.conversationPageClient.writeAMessage_dc9f3f9f')}
        value={text}
        onChange={event => setText(event.target.value)}
        readOnly={sending}
        data-pw='dm-compose-input'
      />
      <UnsavedChangesGuard dirty={phase === 'sending' || text.trim() !== ''} />
      <Button
        type='submit'
        disabled={sending || !text.trim()}
        data-pw='dm-send-button'
      >
        {t('extracted.conversationid.conversationPageClient.send_f6f4688f')}
      </Button>
    </form>
  )
}
