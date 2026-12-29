'use client'

import { useState } from 'react'
import { PaginatedListFooter } from '@/components/shared/paginated-list-footer'
import {
  getModmailMessagesClient,
  type ModmailThread,
  type ModmailMessage,
} from '@/lib/api/client/modmail'
import { ThreadRefreshError } from '@/components/messages/thread-refresh-error'
import { useThreadMessages } from '@/components/messages/use-thread-messages'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ModmailMessageList } from './modmail-message-list'
import { ModmailThreadComposeForm } from './modmail-thread-compose-form'
import { ModmailThreadHeader } from './modmail-thread-header'

interface Props {
  communitySlug: string
  thread: ModmailThread
  initialMessages: ModmailMessage[]
  initialHasMore: boolean
  initialEndCursor: string | null
  isMod: boolean
}

export function ModmailThreadClient({
  communitySlug,
  thread: initialThread,
  initialMessages,
  initialHasMore,
  initialEndCursor,
  isMod,
}: Props) {
  const t = useTranslations()
  const [thread, setThread] = useState<ModmailThread>(initialThread)
  const {
    messages,
    setMessages,
    hasMore,
    loadingMore,
    loadMoreError,
    setLoadMoreError,
    handleLoadMore,
    refreshLatest,
    refreshError,
    refreshing,
  } = useThreadMessages({
    initialMessages,
    initialHasMore,
    initialEndCursor,
    scope: `${communitySlug}/${thread.id}`,
    fetchPage: options => getModmailMessagesClient(communitySlug, thread.id, options),
    loadError: t('extracted.threadid.modmailThreadClient.failedToLoadMoreMessages_d37c5429'),
  })

  return (
    <div
      className='flex flex-col gap-4'
      data-pw='modmail-thread-view'
    >
      <ModmailThreadHeader
        communitySlug={communitySlug}
        thread={thread}
        isMod={isMod}
        onResolved={setThread}
      />

      <PaginatedListFooter
        fetchError={loadMoreError}
        canLoadMore={hasMore}
        loadingMore={loadingMore}
        clearError={() => setLoadMoreError(null)}
        loadMore={() => {
          void handleLoadMore()
        }}
        loadMoreLabel={t('extracted.threadid.modmailThreadClient.loadOlderMessages_f17671d8')}
        endLabel={t('shared.messagesStart')}
      />

      <ModmailMessageList messages={messages} />

      <ThreadRefreshError
        message={refreshError}
        refreshing={refreshing}
        retry={refreshLatest}
      />
      <ModmailThreadComposeForm
        communitySlug={communitySlug}
        threadId={thread.id}
        resolved={Boolean(thread.resolved_at)}
        onResolved={resolved => {
          setThread(resolved)
          return refreshLatest()
        }}
        onSent={message => {
          setMessages(prev => [...prev, message])
          return refreshLatest()
        }}
      />
    </div>
  )
}
