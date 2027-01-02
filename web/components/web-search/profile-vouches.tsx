'use client'

import { useOptionalAuth } from '@/lib/auth/context'
import { PublicVouchNote } from './public-vouch-note'
import type { VouchedLink, UrlVouchSummary } from '@/types/api-responses'
import { LinkPreview } from './web-search-result-item'
import { useLinkVouches } from './use-link-vouches'
import { LinkVouchButton } from './link-vouch-button'

export function ProfileVouches({
  rows,
  authorId,
  returnHref,
}: {
  authorId: string
  rows: (VouchedLink & { vouches: UrlVouchSummary })[]
  returnHref: string
}) {
  const results = rows.map(row => ({ url: { id: row.id }, title: row.title, vouches: row.vouches }))
  const vouchFor = useLinkVouches(results)
  const ownProfile = useOptionalAuth()?.currentUser?.id === authorId
  return (
    <ul className='divide-y divide-border'>
      {rows.map((row, index) => {
        const vouch = vouchFor(results[index]!)
        return (
          <li
            key={row.id}
            className='min-w-0 space-y-2 py-3'
          >
            <LinkPreview
              url={row.url}
              title={row.title}
              hostname={row.hostname}
              description={row.description}
            />
            {row.note && row.note_id && (!ownProfile || !vouch.noteRemoved) && (
              <PublicVouchNote
                authorId={authorId}
                note={{ id: row.note_id, text: row.note }}
              />
            )}
            <LinkVouchButton
              linkName={row.title ?? row.url}
              vouch={vouch}
              returnHref={returnHref}
            />
          </li>
        )
      })}
    </ul>
  )
}
