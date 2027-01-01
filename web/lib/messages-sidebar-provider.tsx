'use client'

import { useCallback, useMemo, useRef, useState, type ReactNode } from 'react'
import { getMyMessagesClient } from '@/lib/api/client/messages'
import { useAuth } from '@/lib/auth/context'
import type { DirectConversation } from '@/types/messages'
import { MessagesSidebarContext, type MessagesSidebarPageInfo } from './messages-sidebar-context'

function MessagesSidebarProvider({ children }: { children: ReactNode }) {
  const [conversations, setConversations] = useState<DirectConversation[]>([])
  const [pageInfo, setPageInfo] = useState<MessagesSidebarPageInfo | null>(null)
  const [isLoaded, setIsLoaded] = useState(false)
  const replaceFirstPage = useCallback(
    (next: DirectConversation[], info: MessagesSidebarPageInfo) => {
      setConversations(prev => {
        const serverIds = new Set(next.map(conversation => conversation.id))
        return dedupeConversations([...prev.filter(c => !serverIds.has(c.id)), ...next])
      })
      setPageInfo(info)
      setIsLoaded(true)
    },
    [],
  )
  const appendPage = useCallback((next: DirectConversation[], info: MessagesSidebarPageInfo) => {
    setConversations(prev => dedupeConversations([...prev, ...next]))
    setPageInfo(info)
    setIsLoaded(true)
  }, [])
  // Only override snapshots that started before a membership change. Later reads can
  // legitimately show the same conversation again after an invitation.
  const pendingPages = useRef(new Set<Map<string, string[] | null>>())
  const loadPage = useCallback(
    async (after?: string, signal?: AbortSignal) => {
      const changes = new Map<string, string[] | null>()
      pendingPages.current.add(changes)
      try {
        const page = await (after ? getMyMessagesClient(after) : getMyMessagesClient())
        if (signal?.aborted) return
        const rows = page.results.flatMap(conversation => {
          const names = changes.get(conversation.id)
          if (names === null) return []
          return names ? { ...conversation, participant_usernames: names } : conversation
        })
        const apply = after ? appendPage : replaceFirstPage
        apply(rows, page.page_info)
      } finally {
        pendingPages.current.delete(changes)
      }
    },
    [appendPage, replaceFirstPage],
  )
  const prependConversation = useCallback((conversation: DirectConversation) => {
    for (const changes of pendingPages.current) {
      changes.set(conversation.id, conversation.participant_usernames ?? [])
    }
    setConversations(prev => dedupeConversations([conversation, ...prev]))
  }, [])
  const removeConversation = useCallback((id: string) => {
    for (const changes of pendingPages.current) changes.set(id, null)
    setConversations(current => current.filter(conversation => conversation.id !== id))
  }, [])
  const updateParticipants = useCallback((id: string, usernames: string[]) => {
    for (const changes of pendingPages.current) changes.set(id, usernames)
    setConversations(current =>
      current.map(conversation =>
        conversation.id === id
          ? { ...conversation, participant_usernames: usernames }
          : conversation,
      ),
    )
  }, [])
  const value = useMemo(
    () => ({
      conversations,
      pageInfo,
      isLoaded,
      loadPage,
      replaceFirstPage,
      appendPage,
      prependConversation,
      updateParticipants,
      removeConversation,
    }),
    [
      conversations,
      pageInfo,
      isLoaded,
      loadPage,
      replaceFirstPage,
      appendPage,
      prependConversation,
      updateParticipants,
      removeConversation,
    ],
  )
  return <MessagesSidebarContext.Provider value={value}>{children}</MessagesSidebarContext.Provider>
}

export function SignedInMessagesSidebarProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth()
  return isAuthenticated ? <MessagesSidebarProvider>{children}</MessagesSidebarProvider> : children
}

function dedupeConversations(conversations: DirectConversation[]): DirectConversation[] {
  const seen = new Set<string>()
  return conversations.filter(conversation => {
    if (seen.has(conversation.id)) return false
    seen.add(conversation.id)
    return true
  })
}
