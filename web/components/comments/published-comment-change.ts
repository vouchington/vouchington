'use client'

import { createContext } from 'react'
import type { Post } from '@/types/posts'

export type PublishedChange = (
  action: 'added' | 'deleted',
  post: Pick<Post, 'id' | 'created_at' | 'archived_at'>,
) => void

export const PublishedCommentChange = createContext<PublishedChange | null>(null)
