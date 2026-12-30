'use client'

import { createContext, useContext, useState } from 'react'
import type { CopyrightNoticeResolvedTarget } from '@/lib/api/client/copyright-notice-targets'
import type { CopyrightStaffQueueItem } from '@/types/copyright-notices'

type DecisionDraft = {
  reopenedAt: string | null
  outcome: 'restrict' | 'no_action'
  rationale: string
  publicExplanation: string
  initialUrl: string
  targetUrl: string
  resolvedTargets: CopyrightNoticeResolvedTarget[]
  targets: CopyrightNoticeResolvedTarget[]
}

// Selecting Restrict alone opens the image picker but does not warrant a navigation warning.
export function hasDecisionEdits(value: DecisionDraft) {
  return (
    value.rationale !== '' ||
    value.publicExplanation !== '' ||
    value.targetUrl !== value.initialUrl ||
    value.targets.length > 0
  )
}

export function useDraftMap() {
  return useState(new Map<string, DecisionDraft>())
}

export const Drafts = createContext<ReturnType<typeof useDraftMap> | null>(null)

export function useDecisionDraft(item: CopyrightStaffQueueItem) {
  const local = useDraftMap()
  const [drafts, setDrafts] = useContext(Drafts) ?? local
  const reopenedAt = item.territorial?.reopened_at ?? null
  const initialUrl = item.territorial?.hosted_use_url ?? ''
  const initial: DecisionDraft = {
    reopenedAt,
    outcome: reopenedAt ? 'restrict' : 'no_action',
    rationale: '',
    publicExplanation: '',
    initialUrl,
    targetUrl: initialUrl,
    resolvedTargets: [],
    targets: [],
  }
  function read(map: Map<string, DecisionDraft>) {
    const saved = map.get(item.id)
    return saved?.reopenedAt === reopenedAt ? saved : initial
  }
  function update(change: Partial<DecisionDraft> | null) {
    setDrafts(previous => {
      const next = new Map(previous)
      const value = change && { ...read(previous), ...change }
      if (
        value &&
        (value.outcome !== initial.outcome ||
          value.resolvedTargets.length > 0 ||
          hasDecisionEdits(value))
      )
        next.set(item.id, value)
      else next.delete(item.id)
      return next
    })
  }
  const draft = read(drafts)
  return { draft, update, dirty: hasDecisionEdits(draft), initialUrl: draft.initialUrl }
}
