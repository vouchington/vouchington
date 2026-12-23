'use client'

import { useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { LabeledInput } from './copyright-form-fields'
import { CopyrightDesignatedAgentHint } from './copyright-designated-agent-hint'
import { CopyrightTargetLookupFailure } from './copyright-target-lookup-failure'
import {
  resolveCopyrightNoticeTargets,
  copyrightNoticeTargetKey,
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
  targets,
  onChange,
  initialUrl = '',
  legend,
  hint,
  postImagesOnly = false,
  lockUrl = false,
  surface,
  maxTargets,
}: {
  targets: CopyrightNoticeResolvedTarget[]
  onChange: (targets: CopyrightNoticeResolvedTarget[]) => void
  initialUrl?: string
  legend?: string
  hint?: ReactNode
  postImagesOnly?: boolean
  lockUrl?: boolean
  surface?: CopyrightNoticeResolvedTarget['surface']
  /** The server's cap on selected images; undefined applies no client-side cap. */
  maxTargets?: number
}) {
  const atCap = (count: number) => maxTargets !== undefined && count >= maxTargets
  const instanceId = useId()
  const [targetUrl, setTargetUrl] = useState(initialUrl)
  const [resolvedTargets, setResolvedTargets] = useState<CopyrightNoticeResolvedTarget[]>([])
  const [resolving, setResolving] = useState(false)
  const t = useTranslations()
  const [lookupFailure, setLookupFailure] = useState<CopyrightTargetLookupReason | null>(null)
  const resolutionRequest = useRef(0)

  async function resolve() {
    if (!targetUrl.trim() || resolving) return
    const request = ++resolutionRequest.current
    const requestedUrl = targetUrl.trim()
    setResolving(true)
    setLookupFailure(null)
    try {
      const resolved = await resolveCopyrightNoticeTargets(requestedUrl, t)
      if (request !== resolutionRequest.current) return
      const postChoices = postImagesOnly ? copyrightStaffPostImageChoices(resolved) : resolved
      const choices = postChoices.filter(item => !surface || item.surface === surface)
      setResolvedTargets(choices)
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
      if (request !== resolutionRequest.current) return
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
      setResolvedTargets([])
      onChange([])
    } finally {
      if (request === resolutionRequest.current) setResolving(false)
    }
  }

  function updateUrl(value: string) {
    resolutionRequest.current++
    setTargetUrl(value)
    setResolvedTargets([])
    setLookupFailure(null)
    setResolving(false)
    onChange([])
  }

  function toggle(target: CopyrightNoticeResolvedTarget, checked: boolean) {
    if (checked && atCap(targets.length)) return
    onChange(
      checked
        ? [...targets, target]
        : targets.filter(
            selected => copyrightNoticeTargetKey(selected) !== copyrightNoticeTargetKey(target),
          ),
    )
  }

  return (
    <fieldset className='space-y-3 rounded border p-3'>
      <legend className='px-1 text-sm font-medium'>
        {legend ?? t('extracted.actions.hostedMaterial_1b4103d8')}
      </legend>
      <p className='text-sm text-muted-foreground'>
        {postImagesOnly
          ? 'Paste a Vouchington post URL and select each image named in the notice.'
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
      {resolvedTargets.length > 0 && (
        <div
          data-pw='copyright-target-results'
          className='space-y-2'
        >
          {resolvedTargets.map((target, index) => {
            const key = copyrightNoticeTargetKey(target)
            const id = `${instanceId}-copyright-notice-target-${index}`
            const label =
              target.caption.trim() ||
              t('extracted.actions.imageIndex_4107c019', { index: target.order_index + 1 })
            return (
              <Label
                aria-label={t('extracted.actions.hostedImageIndexLabel_4cf64b26', {
                  index: index + 1,
                  label,
                })}
                className='flex items-center gap-2 text-sm'
                htmlFor={id}
                key={key}
              >
                <Checkbox
                  id={id}
                  checked={targets.some(selected => copyrightNoticeTargetKey(selected) === key)}
                  disabled={
                    !targets.some(selected => copyrightNoticeTargetKey(selected) === key) &&
                    atCap(targets.length)
                  }
                  onCheckedChange={checked => toggle(target, checked === true)}
                />
                {label}
              </Label>
            )
          })}
        </div>
      )}
      {maxTargets !== undefined && resolvedTargets.length > maxTargets && (
        <p className='text-sm text-muted-foreground'>
          {t('extracted.actions.aNoticeCanIdentifyUpTo_671a75b8', { count: maxTargets })}
        </p>
      )}
    </fieldset>
  )
}
