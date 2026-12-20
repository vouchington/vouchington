'use client'

import { useState, useSyncExternalStore } from 'react'
import { useSnapshotStream } from '../use-snapshot-stream'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import type { QueueStats } from '@/lib/api/client/mq'

type Counts = Pick<QueueStats, 'waiting' | 'active' | 'failed' | 'delayed'>
type QueueSnapshot = { queues: Counts[] | null; loadedAt: string }

function parseCounts(data: string): Counts[] | null {
  try {
    const value: unknown = JSON.parse(data)
    if (!value || typeof value !== 'object' || !('queues' in value)) return null
    const queues = value.queues
    if (
      !Array.isArray(queues) ||
      !queues.every(
        (queue): queue is Counts =>
          typeof queue?.waiting === 'number' &&
          typeof queue.active === 'number' &&
          typeof queue.failed === 'number' &&
          typeof queue.delayed === 'number',
      )
    )
      return null
    return queues
  } catch {
    return null
  }
}

function subscribeVisibility(notify: () => void) {
  document.addEventListener('visibilitychange', notify)
  return () => document.removeEventListener('visibilitychange', notify)
}

export function QueueActivity({ queues, loadedAt }: QueueSnapshot) {
  const [live, setLive] = useState(false)
  const [update, setUpdate] = useState<(QueueSnapshot & { base: string }) | null>(null)

  const visible = useSyncExternalStore(
    subscribeVisibility,
    () => !document.hidden,
    () => false,
  )
  const disconnected = useSnapshotStream({
    url: '/api/v1/mq/stream',
    enabled: live && visible,
    eventName: 'stats',
    maxReattachments: 5,
    onSnapshot(event) {
      if (typeof event.data !== 'string') return
      const next = parseCounts(event.data)
      if (next) setUpdate({ queues: next, loadedAt: new Date().toISOString(), base: loadedAt })
    },
  })

  const snapshot = update?.base === loadedAt ? update : { queues, loadedAt }
  const counts = snapshot.queues
  return (
    <section className='mb-6 space-y-2'>
      <div className='flex items-center gap-2'>
        <Checkbox
          id='queue-live'
          checked={live}
          onCheckedChange={checked => setLive(checked === true)}
        />
        <Label htmlFor='queue-live'>Live updates</Label>
      </div>
      {live && visible && disconnected && (
        <output>Disconnected. Toggle live updates to reconnect.</output>
      )}
      {counts ? (
        <>
          <p className='flex flex-wrap gap-4'>
            {(['waiting', 'active', 'delayed', 'failed'] as const).map(field => (
              <span key={field}>
                {counts.reduce((sum, queue) => sum + queue[field], 0)} {field}
              </span>
            ))}
          </p>
          <p className='text-sm text-muted-foreground'>
            Queue counts loaded{' '}
            <time dateTime={snapshot.loadedAt}>{new Date(snapshot.loadedAt).toUTCString()}</time>
          </p>
        </>
      ) : (
        <p>Queue counts unavailable</p>
      )}
    </section>
  )
}
