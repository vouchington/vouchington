'use client'

import {
  useMemo,
  useContext,
  useRef,
  useState,
  useLayoutEffect,
  type ReactNode,
  type Ref,
} from 'react'
import { Button } from '@/components/ui/button'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { Post } from '@/types/posts'

import { RevealContext } from './use-comment-fold'
export function CommentReveals({
  children,
  folded,
}: {
  children: ReactNode
  folded: readonly string[]
}) {
  const parent = useContext(RevealContext)
  const [ids, setIds] = useState<ReadonlySet<string>>(new Set())
  const value = useMemo(() => {
    function show(id: string) {
      setIds(previous => new Set(previous).add(id))
    }
    return parent ? { ...parent, folded: [...parent.folded, ...folded] } : { ids, show, folded }
  }, [parent, folded, ids])
  return <RevealContext.Provider value={value}>{children}</RevealContext.Provider>
}

export function FoldedComment({
  reason,
  onShow,
  buttonRef,
}: {
  reason: 'blocked' | 'muted'
  onShow: () => void
  buttonRef?: Ref<HTMLButtonElement>
}) {
  const t = useTranslations()
  return (
    <div className='flex flex-wrap items-center gap-2 text-sm wrap-anywhere text-muted-foreground'>
      {reason === 'blocked' ? t('shared.comments.blocked') : t('shared.comments.muted')}
      <Button
        ref={buttonRef}
        className='h-auto max-w-full whitespace-normal'
        type='button'
        variant='ghost'
        size='sm'
        onClick={onShow}
      >
        {t('shared.comments.show')}
      </Button>
    </div>
  )
}

export function PermalinkComment({
  id,
  reason,
  children,
}: {
  id: string
  reason: Post['comment_fold_reason']
  children: ReactNode
}) {
  const reveals = useContext(RevealContext)
  const body = useRef<HTMLDivElement>(null)
  const requested = useRef(false)
  const folded = reason && !reveals?.ids.has(id)
  useLayoutEffect(() => {
    if (requested.current) body.current?.focus()
    requested.current = false
  }, [folded])
  if (!reason) return children
  if (folded)
    return (
      <FoldedComment
        reason={reason}
        onShow={() => {
          requested.current = true
          reveals?.show(id)
        }}
      />
    )
  return (
    <div
      ref={body}
      tabIndex={-1}
    >
      {children}
    </div>
  )
}
