'use client'
import onError from '@/lib/on-error'
import { useLayoutEffect, useState, useRef } from 'react'
import { Button } from '@/components/ui/button'
import {
  fields,
  fetchCalibration,
  type Change,
  type Field,
  type Report,
} from '@/lib/api/client/embedding-calibration'
import { StalePairs } from './stale-pairs'
import { EmbeddingCurve } from './embedding-curve'

const shortcuts = new Map<string, 'same' | 'different' | 'skip'>([
  ['s', 'same'],
  ['d', 'different'],
  ['k', 'skip'],
])
export function EmbeddingCalibration() {
  const [field, setField] = useState<Field>('story_distance')
  const [data, setData] = useState<Report>()
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState('')
  const busy = useRef(false)
  const [editing, setEditing] = useState('')
  const pair = data?.rows.find(row => !row.stale && (editing ? row.id === editing : !row.label))
  async function perform(change: Change, next = field) {
    if (busy.current) return
    busy.current = true
    setPending(true)
    setMessage('')
    try {
      const report = await fetchCalibration(next, change)
      setField(next)
      setData(report)
      setEditing('')
      if (change.action === 'apply') setMessage('Threshold saved.')
    } catch (err) {
      const fallback = 'Unable to update calibration. Check available embeddings and refresh.'
      onError(err, { fallback })
      setMessage(fallback)
    } finally {
      busy.current = false
      setPending(false)
    }
  }
  useLayoutEffect(() => {
    if (!pair || pending) return
    function key(event: KeyboardEvent) {
      if (
        !pair ||
        event.altKey ||
        event.metaKey ||
        event.ctrlKey ||
        event.repeat ||
        event.target instanceof HTMLSelectElement ||
        event.target instanceof HTMLInputElement ||
        event.target instanceof HTMLTextAreaElement
      )
        return
      const label = shortcuts.get(event.key)
      if (label) {
        event.preventDefault()
        void perform({ action: 'label', id: pair.id, label })
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  })
  return (
    <fieldset
      disabled={pending}
      className='min-w-0 space-y-4 rounded-lg border p-4'
    >
      <legend className='px-2 font-semibold'>Embedding calibration</legend>
      <div className='flex flex-wrap gap-2'>
        {Object.entries(fields).map(([name, title]) => (
          <Button
            key={name}
            variant={data && name === field ? 'default' : 'outline'}
            onClick={() => perform({ action: 'read' }, name as Field)}
          >
            {title}
          </Button>
        ))}
      </div>
      <output aria-live='polite'>{pending ? 'Updating…' : message}</output>
      {data && (
        <>
          <h2 className='text-lg font-semibold'>
            {fields[field]} · Current {data.current}
          </h2>
          <p>
            {data.size} confirmed · Precision floor {Math.round(data.floor * 100)}%
          </p>
          <Button
            variant='outline'
            onClick={() => perform({ action: 'sample' })}
          >
            Sample pairs
          </Button>
          <StalePairs rows={data.rows} />
          <details>
            <summary className='cursor-pointer'>Review a label</summary>
            <div className='max-h-48 overflow-y-auto'>
              <Button
                variant='outline'
                onClick={() => setEditing('')}
              >
                Next unlabelled pair
              </Button>
              {data.rows.map(
                row =>
                  row.label &&
                  !row.stale && (
                    <Button
                      variant='ghost'
                      key={row.id}
                      aria-pressed={editing === row.id}
                      className='block h-auto w-full whitespace-normal break-words border-b p-2 text-left aria-pressed:bg-muted'
                      onClick={() => setEditing(row.id)}
                    >
                      {row.label} · {row.left_text?.slice(0, 40) ?? 'Untitled'} /{' '}
                      {row.right_text?.slice(0, 40) ?? 'Untitled'}
                    </Button>
                  ),
              )}
            </div>
          </details>
          {pair && (
            <section className='space-y-3'>
              <div className='grid gap-3 sm:grid-cols-2'>
                {[pair.left_text, pair.right_text].map((text, i) => (
                  <article
                    key={i === 0 ? 'left' : 'right'}
                    className='min-w-0 break-words rounded-md bg-muted p-4'
                  >
                    <h3 className='font-medium'>
                      {field === 'search_distance'
                        ? i
                          ? 'Result'
                          : 'Query'
                        : i
                          ? 'Item B'
                          : 'Item A'}
                    </h3>
                    {text || 'Untitled'}
                  </article>
                ))}
              </div>
              <p>
                Distance {pair.distance.toFixed(4)}{' '}
                {pair.hint !== null && `· Starting label ${pair.hint ? 'same' : 'different'}`}
              </p>
              {field === 'search_distance' && (
                <p>Choose Same if this result should appear for the query.</p>
              )}
              <div className='flex flex-wrap gap-2'>
                {(['same', 'different', 'skip'] as const).map((label, i) => (
                  <Button
                    key={label}
                    variant='outline'
                    onClick={() => perform({ action: 'label', id: pair.id, label })}
                  >
                    {['Same (S)', 'Different (D)', 'Skip (K)'][i]}
                  </Button>
                ))}
              </div>
            </section>
          )}
          {data.suggestion ? (
            <div className='flex flex-wrap items-center gap-3'>
              <strong>Suggested {data.suggestion.threshold}</strong>
              <Button
                disabled={data.suggestion.threshold === data.current}
                onClick={() => perform({ action: 'apply', threshold: data.suggestion!.threshold })}
              >
                Apply suggestion
              </Button>
            </div>
          ) : (
            <p>
              {data.size
                ? 'No threshold meets the precision floor with a true match.'
                : 'Confirm labels to calculate a suggestion.'}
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
