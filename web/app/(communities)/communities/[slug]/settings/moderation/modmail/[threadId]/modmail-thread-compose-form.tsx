'use client'

import { UnsavedChangesGuard } from '@/components/shared/unsaved-changes-guard'
import { useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Textarea } from '@/components/ui/textarea'
import { ApiError } from '@vouchington/api-client'
import {
  getModmailThreadClient,
  sendModmailMessage,
  type ModmailMessage,
  type ModmailThread,
} from '@/lib/api/client/modmail'
import { useAddOnce } from '@/hooks/use-add-once'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ModmailThreadComposeForm({
  communitySlug,
  threadId,
  resolved,
  onResolved,
  onSent,
}: {
  communitySlug: string
  threadId: string
  resolved: boolean
  onResolved: (thread: ModmailThread) => Promise<void>
  onSent: (message: ModmailMessage) => Promise<void>
}) {
  const t = useTranslations()
  const [text, setText] = useState('')
  const [phase, setPhase] = useState<'idle' | 'sending' | 'refreshing'>('idle')
  const sending = phase !== 'idle'
  const [rejectedAfterResolution, setRejectedAfterResolution] = useState(false)
  const sendMessageOnce = useAddOnce((body: string, key) =>
    sendModmailMessage(communitySlug, threadId, body, key),
  )
  const inputRef = useRef<HTMLTextAreaElement>(null)

  if (resolved && !text && phase !== 'sending') return null

  async function handleSendError(sendError: unknown) {
    const fallback = t('extracted.threadid.modmailThreadClient.failedToSendMessage_66b8e077')
    if (sendError instanceof ApiError && sendError.status === 409) {
      try {
        const { thread } = await getModmailThreadClient(communitySlug, threadId)
        if (thread.resolved_at) {
          setRejectedAfterResolution(true)
          await onResolved(thread)
          return
        }
      } catch (err) {
        onError(err, { fallback })
        return
      }
    }
    onError(sendError, { fallback })
  }

  async function handleSend() {
    const trimmed = text.trim()
    if (!trimmed || sending || resolved) return

    setText('')
    setPhase('sending')
    // An empty form disables the Send button, which would drop the keyboard focus.
    inputRef.current?.focus()
    try {
      const result = await sendMessageOnce(trimmed)
      setPhase('refreshing')
      await onSent(result.message)
    } catch (err) {
      setText(text)
      await handleSendError(err)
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
        placeholder={t('extracted.threadid.modmailThreadClient.writeAReply_182fe0aa')}
        value={text}
        onChange={event => setText(event.target.value)}
        readOnly={sending || resolved}
        data-pw='modmail-compose-input'
      />
      <UnsavedChangesGuard dirty={phase === 'sending' || text.trim() !== ''} />
      {rejectedAfterResolution && <p role='alert'>{t('shared.modmail.replyRejected')}</p>}
      {!resolved && (
        <Button
          type='submit'
          disabled={sending || !text.trim()}
          data-pw='modmail-send-button'
        >
          {t('extracted.threadid.modmailThreadClient.send_f6f4688f')}
        </Button>
      )}
    </form>
  )
}
