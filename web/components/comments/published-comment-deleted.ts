'use client'

import { createContext } from 'react'

export const PublishedCommentDeleted = createContext<((id: string) => void) | null>(null)
