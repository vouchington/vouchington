'use client'

import { useState } from 'react'
import { useRemovalFocus } from '@/hooks/use-removal-focus'
import type { TopicClaim } from '@/types/topic-claims'
import { TopicClaimReview } from './topic-claim-review'

interface TopicClaimListProps {
  claims: TopicClaim[]
  emptyMessage: string
}

export function TopicClaimList({ claims, emptyMessage }: TopicClaimListProps) {
  const [decided, setDecided] = useState<string | null>(null)
  const container = useRemovalFocus(decided)
  return (
    <div
      className='space-y-3'
      ref={container}
    >
      {claims.map(claim => (
        <TopicClaimReview
          key={claim.id}
          claim={claim}
          onDecision={setDecided}
        />
      ))}
      {!claims.length && (
        <p
          className='text-sm text-muted-foreground'
          tabIndex={-1}
          data-focus-fallback
        >
          {emptyMessage}
        </p>
      )}
    </div>
  )
}
