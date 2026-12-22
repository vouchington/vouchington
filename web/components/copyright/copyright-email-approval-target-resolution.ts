'use client'

import type { Translator } from '@ts-shared/ui-messages'
import onError from '@/lib/on-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import { CopyrightTargetLookupError } from '@/lib/api/client/copyright-target-lookup-error'
import { useEffectEvent, useEffect, useState } from 'react'
import {
  resolveCopyrightNoticeTargets,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import type {
  CopyrightEmailApprovalDraft,
  CopyrightEmailApprovalTarget,
} from './copyright-email-approval-model'

export function useCopyrightEmailApprovalTargetResolution(
  draft: CopyrightEmailApprovalDraft,
  onChange: (draft: CopyrightEmailApprovalDraft) => void,
) {
  const t = useTranslations()
  const resolve = useEffectEvent((target: CopyrightEmailApprovalTarget) => resolveTarget(target, t))
  const [resolved, setResolved] = useState<Record<string, CopyrightNoticeResolvedTarget[]>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  useEffect(() => {
    const pending = draft.targets.filter(
      target => target.resolution_status === 'pending' && target.target_url.trim(),
    )
    if (pending.length === 0) return undefined
    let current = true
    void Promise.all(pending.map(target => resolve(target))).then(results => {
      if (!current) return
      const failed = new Map(results.filter(isFailure))
      setResolved(previous => ({
        ...previous,
        ...Object.fromEntries(results.filter(isResolved)),
      }))
      setErrors(previous => ({ ...previous, ...Object.fromEntries(failed) }))
      onChange({
        ...draft,
        targets: draft.targets.map(target =>
          results.some(([id]) => id === target.id)
            ? { ...target, resolution_status: failed.has(target.id) ? 'failed' : 'resolved' }
            : target,
        ),
      })
    })
    return () => {
      current = false
    }
  }, [draft, onChange])
  return { errors, resolved }
}

async function resolveTarget(target: CopyrightEmailApprovalTarget, t: Translator) {
  try {
    return [target.id, await resolveCopyrightNoticeTargets(target.target_url.trim(), t)] as const
  } catch (err) {
    return [
      target.id,
      err instanceof CopyrightTargetLookupError
        ? err.message
        : onError(err, { display: 'inline', fallback: t('shared.requestError.resolveUrl') }),
    ] as const
  }
}

function isFailure(
  result: readonly [string, CopyrightNoticeResolvedTarget[] | string],
): result is readonly [string, string] {
  return typeof result[1] === 'string'
}

function isResolved(
  result: readonly [string, CopyrightNoticeResolvedTarget[] | string],
): result is readonly [string, CopyrightNoticeResolvedTarget[]] {
  return Array.isArray(result[1])
}
