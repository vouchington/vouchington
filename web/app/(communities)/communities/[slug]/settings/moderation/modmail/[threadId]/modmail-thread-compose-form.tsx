'use client'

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
  onResolved: (thread: ModmailThread) => void
  onSent: (message: ModmailMessage) => void
}) {
  const t = useTranslations()
  const [text, setText] = useState('')
  const [sending, setSending] = useState(false)
  const inputRef = useRef<HTMLTextAreaElement>(null)

  if (resolved && !text) return null

  async function handleSendError(sendError: unknown) {
    const fallback = t('extracted.threadid.modmailThreadClient.failedToSendMessage_66b8e077')
    if (sendError instanceof ApiError && sendError.status === 409) {
      try {
        const { thread } = await getModmailThreadClient(communitySlug, threadId)
        if (thread.resolved_at) {
          onResolved(thread)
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
    setSending(true)
    // An empty form disables the Send button, which would drop the keyboard focus.
    inputRef.current?.focus()
    try {
      const result = await sendModmailMessage(communitySlug, threadId, trimmed)
      onSent(result.message)
    } catch (err) {
      setText(text)
      await handleSendError(err)
    } finally {
      setSending(false)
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
      {resolved ? (
        <p role='alert'>
          {t('extracted.threadid.modmailThreadClient.resolved_dc676b42')}
          {' — '}
          {t('extracted.threadid.modmailThreadClient.failedToSendMessage_66b8e077')}
        </p>
      ) : (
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
