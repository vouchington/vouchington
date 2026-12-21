'use client'

import { useEffect } from 'react'
import { queueEvent } from '@/lib/api/client/events'

interface Props {
  kind: 'topic' | 'post' | 'user'
  id: string
}

export function EntityViewTracker({ kind, id }: Props) {
  useEffect(() => {
    queueEvent({ type: 'page_view', page_kind: kind, page_id: id })
  }, [kind, id])

  return null
}
