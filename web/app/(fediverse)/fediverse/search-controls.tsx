'use client'

import type { ComponentProps } from 'react'
import Link from 'next/link'
import { recordFilter, recordSearch } from '@/lib/api/client/reader-interaction'

export function FediverseForm(props: ComponentProps<'form'>) {
  return (
    <form
      {...props}
      onSubmit={event => {
        const input = event.currentTarget.elements.namedItem('q')
        if (input instanceof HTMLInputElement) recordSearch('fediverse', input.value.trim())
      }}
    />
  )
}

export function ProviderFilterLink({
  provider,
  ...props
}: ComponentProps<typeof Link> & { provider: string }) {
  return (
    <Link
      {...props}
      onNavigate={() => {
        const current = new URLSearchParams(window.location.search).get('provider') ?? 'all'
        if (current !== provider) recordFilter('fediverse', 'provider', provider)
      }}
    />
  )
}
