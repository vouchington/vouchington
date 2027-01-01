'use client'

import { createContext, use } from 'react'
import type { DirectConversation, DirectConversationsResponse } from '@/types/messages'

export type MessagesSidebarPageInfo = DirectConversationsResponse['page_info']

export interface MessagesSidebarContextValue {
  conversations: DirectConversation[]
  pageInfo: MessagesSidebarPageInfo | null
  isLoaded: boolean
  loadPage: (after?: string, signal?: AbortSignal) => Promise<void>
  replaceFirstPage: (conversations: DirectConversation[], pageInfo: MessagesSidebarPageInfo) => void
  appendPage: (conversations: DirectConversation[], pageInfo: MessagesSidebarPageInfo) => void
  updateParticipants: (id: string, usernames: string[]) => void
  removeConversation: (id: string) => void
  prependConversation: (conversation: DirectConversation) => void
}

export const MessagesSidebarContext = createContext<MessagesSidebarContextValue | null>(null)

export function useOptionalMessagesSidebar(): MessagesSidebarContextValue | null {
  return use(MessagesSidebarContext)
}
