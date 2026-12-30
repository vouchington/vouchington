'use client'
import onError from '@/lib/on-error'
import { useLayoutEffect, useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  fetchCalibration,
  type Change,
  type Field,
  type Report,
} from '@/lib/api/client/embedding-calibration'
import { StalePairs } from './stale-pairs'
import { EmbeddingCurve } from './embedding-curve'

import { calibrationShortcut } from './calibration-shortcut'
import { CalibrationPair } from './calibration-pair'
import { LabelReview } from './label-review'
import { CALIBRATION_FIELD_LABEL_KEYS } from '@/lib/i18n/code-labels/embedding-calibration'
import { useTranslations } from '@/lib/i18n/use-translations'
export function EmbeddingCalibration() {
  const t = useTranslations()
  const [field, setField] = useState<Field>('story_distance')
  const [data, setData] = useState<Report>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<'saved' | 'failed'>()
  const busy = useRef(false)
  const [editing, setEditing] = useState('')
  const pair = data?.rows.find(row => !row.stale && (editing ? row.id === editing : !row.label))
  async function perform(change: Change, next = field) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setMessage(undefined)
    try {
      const report = await fetchCalibration(next, change)
      setField(next)
      setData(report)
      setEditing('')
      if (change.action === 'apply') setMessage('saved')
    } catch (err) {
      onError(err, { fallback: t('evals.calibration.failed') })
      setMessage('failed')
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  useLayoutEffect(() => {
    if (!pair || pending) return
    function key(event: KeyboardEvent) {
      if (!pair) return
      const label = calibrationShortcut(event)
      if (label) {
        event.preventDefault()
        void perform({ action: 'label', id: pair.id, label })
      }
    }
    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- single keys go through isSingleKeyPress
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  return (
    <fieldset
      disabled={pending}
      className='min-w-0 space-y-4'
    >
      <p className='max-w-prose text-muted-foreground'>{t('evals.calibration.help')}</p>
      <div className='flex flex-wrap gap-2'>
        {(Object.keys(CALIBRATION_FIELD_LABEL_KEYS) as Field[]).map(name => (
          <Button
            key={name}
            variant={data && name === field ? 'default' : 'outline'}
            onClick={() => perform({ action: 'read' }, name)}
          >
            {t(CALIBRATION_FIELD_LABEL_KEYS[name])}
          </Button>
        ))}
      </div>
      <output aria-live='polite'>
        {pending && t('evals.calibration.updating')}
        {!pending && message === 'saved' && t('evals.calibration.saved')}
        {!pending && message === 'failed' && t('evals.calibration.failed')}
      </output>
      {data && (
        <>
          <h2 className='text-lg font-semibold'>
            {t('evals.calibration.current', {
              field: t(CALIBRATION_FIELD_LABEL_KEYS[field]),
              value: String(data.current),
            })}
          </h2>
          <p>
            {t('evals.calibration.confirmed', {
              count: String(data.size),
              floor: String(Math.round(data.floor * 100)),
            })}
          </p>
          <Button
            variant='outline'
            onClick={() => perform({ action: 'sample' })}
          >
            {t('evals.calibration.samplePairs')}
          </Button>
          <StalePairs rows={data.rows} />
          <LabelReview
            rows={data.rows}
            editing={editing}
            edit={setEditing}
          />
          {pair && (
            <CalibrationPair
              field={field}
              pair={pair}
              decide={label => perform({ action: 'label', id: pair.id, label })}
            />
          )}
          {data.suggestion ? (
            <div className='flex flex-wrap items-center gap-3'>
              <strong>
                {t('evals.calibration.suggested', { value: String(data.suggestion.threshold) })}
              </strong>
              <Button
                disabled={data.suggestion.threshold === data.current}
                onClick={() => perform({ action: 'apply', threshold: data.suggestion!.threshold })}
              >
                {t('evals.calibration.applySuggestion')}
              </Button>
            </div>
          ) : (
            <p>
              {data.size
                ? t('evals.calibration.noThreshold')
                : t('evals.calibration.confirmLabels')}
            </p>
          )}
          {data.size > 0 && (
            <EmbeddingCurve
              key={field}
              field={field}
              data={data}
            />
          )}
        </>
      )}
    </fieldset>
  )
}
