'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { CopyrightNoticeTargetResults } from './copyright-notice-target-results'
import { LabeledInput } from './copyright-form-fields'
import { CopyrightDesignatedAgentHint } from './copyright-designated-agent-hint'
import { CopyrightTargetLookupFailure } from './copyright-target-lookup-failure'
import {
  resolveCopyrightNoticeTargets,
  type CopyrightNoticeResolvedTarget,
} from '@/lib/api/client/copyright-notice-targets'
import {
  CopyrightTargetLookupError,
  type CopyrightTargetLookupReason,
} from '@/lib/api/client/copyright-target-lookup-error'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError from '@/lib/on-error'
import { copyrightStaffPostImageChoices } from './copyright-notice-target-picker-staff'

export function CopyrightNoticeTargetPicker({
  disabled,
  targets,
  onChange,
  onUrlDirtyChange,
  onUrlChange,
  initialUrl = '',
  initialResolvedTargets,
  onResolvedTargetsChange,
  legend,
  hint,
  postImagesOnly = false,
  lockUrl = false,
  surface,
  maxTargets,
}: {
  disabled?: boolean
  targets: CopyrightNoticeResolvedTarget[]
  onChange: (targets: CopyrightNoticeResolvedTarget[]) => void
  onUrlChange?: (value: string) => void
  onUrlDirtyChange?: (dirty: boolean) => void
  initialUrl?: string
  initialResolvedTargets?: CopyrightNoticeResolvedTarget[]
  onResolvedTargetsChange?: (choices: CopyrightNoticeResolvedTarget[]) => void
  legend?: string
  hint?: ReactNode
  postImagesOnly?: boolean
  lockUrl?: boolean
  surface?: CopyrightNoticeResolvedTarget['surface']
  /** The server's cap on selected images; undefined applies no client-side cap. */
  maxTargets?: number
}) {
  const instanceId = useId()
  const [targetUrl, setTargetUrl] = useState(initialUrl)
  const [resolvedTargets, setResolvedTargets] = useState<CopyrightNoticeResolvedTarget[]>(
    initialResolvedTargets ?? [],
  )
  const [resolving, setResolving] = useState(false)
  const t = useTranslations()
  const [lookupFailure, setLookupFailure] = useState<CopyrightTargetLookupReason | null>(null)
  const fieldset = useRef<HTMLFieldSetElement>(null)
  const resolutionRequest = useRef(0)

  function updateResolvedTargets(choices: CopyrightNoticeResolvedTarget[]) {
    setResolvedTargets(choices)
    onResolvedTargetsChange?.(choices)
  }

  async function resolve() {
    if (!targetUrl.trim() || resolving) return
    const request = ++resolutionRequest.current
    // A parent form can lock the picker while the request is in flight.
    const canApply = () =>
      request === resolutionRequest.current && fieldset.current?.matches(':enabled')
    const requestedUrl = targetUrl.trim()
    setResolving(true)
    setLookupFailure(null)
    try {
      const resolved = await resolveCopyrightNoticeTargets(requestedUrl, t)
      if (!canApply()) return
      const postChoices = postImagesOnly ? copyrightStaffPostImageChoices(resolved) : resolved
      const choices = postChoices.filter(item => !surface || item.surface === surface)
      updateResolvedTargets(choices)
      // The reason names the filter that emptied the list, so each message gives an instruction
      // that fits the picker: only the post-only picker can be told to paste a post link.
      const emptyReason =
        resolved.length === 0
          ? 'no-images'
          : postChoices.length === 0
            ? 'wrong-surface'
            : 'wrong-kind'
      setLookupFailure(choices.length === 0 ? emptyReason : null)
      onChange([])
    } catch (err) {
      if (!canApply()) return
      if (err instanceof CopyrightTargetLookupError) {
        // The claimant can fix these themselves, so they get the inline message and no error report.
        setLookupFailure(err.reason)
      } else {
        onError(err, {
          fallback: t('copyright.targetLookup.unavailable'),
          tags: { form: 'copyright-notice-target' },
        })
        setLookupFailure('unavailable')
      }
      updateResolvedTargets([])
      onChange([])
    } finally {
      if (request === resolutionRequest.current) setResolving(false)
    }
  }

  function updateUrl(value: string) {
    resolutionRequest.current++
    setTargetUrl(value)
    onUrlChange?.(value)
    onUrlDirtyChange?.(value !== initialUrl)
    updateResolvedTargets([])
    setLookupFailure(null)
    setResolving(false)
    onChange([])
  }

  return (
    <fieldset
      ref={fieldset}
      className='min-w-0 space-y-3 rounded border p-4'
      disabled={disabled}
    >
      <legend className='-mx-1 px-1 text-sm font-medium'>
        {legend ?? t('extracted.actions.hostedMaterial_1b4103d8')}
      </legend>
      <p className='text-sm text-muted-foreground'>
        {postImagesOnly
          ? t('shared.pages.copyright.pastePostUrl')
          : t('extracted.actions.pasteTheUrlOfAVoucha_66da7edf')}
      </p>
      <div className='flex gap-2'>
        <div className='flex-1'>
          {lockUrl ? (
            <p className='text-sm text-muted-foreground'>Hosted use: {targetUrl}</p>
          ) : (
            <LabeledInput
              id={`${instanceId}-copyright-target-url`}
              label={t('extracted.actions.hostedUseUrl_dc33ca70')}
              type='url'
              value={targetUrl}
              onChange={event => updateUrl(event.target.value)}
              required
            />
          )}
        </div>
        <Button
          data-pw='copyright-notice-target-picker-resolve'
          className='mt-6'
          type='button'
          disabled={!targetUrl.trim() || resolving}
          onClick={resolve}
        >
          {resolving
            ? t('extracted.actions.findingMaterial_26d67b1a')
            : t('extracted.actions.findHostedMaterial_e584e07e')}
        </Button>
      </div>
      {!lockUrl && !targetUrl.trim() && (
        <p className='text-sm text-muted-foreground'>{t('copyright.targetLookup.enterUrl')}</p>
      )}
      {lookupFailure && <CopyrightTargetLookupFailure reason={lookupFailure} />}
      {hint === undefined ? <CopyrightDesignatedAgentHint /> : hint}
      <CopyrightNoticeTargetResults
        disabled={disabled}
        instanceId={instanceId}
        resolvedTargets={resolvedTargets}
        targets={targets}
        onChange={onChange}
        maxTargets={maxTargets}
      />
    </fieldset>
  )
}
