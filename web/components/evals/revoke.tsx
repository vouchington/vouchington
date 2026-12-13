'use client'
import { useState, useTransition } from 'react'
import { Button } from '@/components/ui/button'
import { removeEvalKey } from '@/lib/api/client/evals'
import type { Workspace } from '@/types/evals'

export function RevokeEvalKeys({ initial }: { initial: Workspace['keys'] }) {
  const [keys, setKeys] = useState(initial)
  const [pending, start] = useTransition()
  const [message, setMessage] = useState('')
  return (
    <section className='space-y-3'>
      <h2 className='font-semibold'>Evaluation provider keys</h2>
      {keys.map(key => (
        <Button
          key={key.id}
          type='button'
          disabled={pending}
          variant='outline'
          onClick={() =>
            start(async () => {
              try {
                await removeEvalKey(key.id)
                setKeys(current => current.filter(item => item.id !== key.id))
                setMessage('Key removed.')
              } catch {
                setMessage('Key removal failed. Try again.')
              }
            })
          }
        >
          Remove {key.provider} · {key.last_four}
        </Button>
      ))}
      <output>{message}</output>
    </section>
  )
}
