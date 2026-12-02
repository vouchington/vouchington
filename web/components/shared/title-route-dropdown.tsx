'use client'

import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Button } from '@/components/ui/button'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { cn } from '@/lib/utils'

export interface TitleRouteDropdownItem {
  label: string
  href: string
  active?: boolean
  dataPw?: string
}

interface TitleRouteDropdownProps {
  label: string
  items: TitleRouteDropdownItem[]
  dataPw?: string
  className?: string
}

export function TitleRouteDropdown({
  label,
  items,
  dataPw = 'feed-title-dropdown-trigger',
  className,
}: TitleRouteDropdownProps) {
  const didHydrate = useDidHydrate()

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        asChild
        disabled={!didHydrate}
      >
        <Button
          type='button'
          variant='ghost'
          className={cn(
            'h-auto min-w-0 max-w-full justify-start whitespace-normal px-0 py-0 text-left text-2xl font-semibold hover:bg-transparent',
            className,
          )}
          data-pw={dataPw}
        >
          <span className='min-w-0 break-words'>{label}</span>
          <ChevronDown className='ml-1 h-5 w-5 shrink-0' />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align='start'
        className='w-auto min-w-0 max-w-[calc(100vw-2rem)]'
      >
        {items.map(item => (
          <DropdownMenuItem
            key={item.href}
            asChild
          >
            <Link
              href={item.href}
              prefetch={false}
              aria-current={item.active ? 'page' : undefined}
              // oxlint-disable-next-line no-mistakes/playwright-literals -- route item IDs come from caller-provided item config; literals live on callers
              data-pw={item.dataPw}
              className={cn('whitespace-normal', item.active && 'font-semibold')}
            >
              {item.label}
            </Link>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
