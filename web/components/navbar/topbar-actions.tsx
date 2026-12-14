'use client'

import { PenSquare, Search } from 'lucide-react'

import type { dialogPreloadHandlers } from '@/lib/preload-dialog'
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import { useIsMac } from '@/hooks/use-is-mac'
import { useTranslations } from '@/lib/i18n/use-translations'

interface NavbarSearchButtonProps {
  onOpenSearch: () => void
  preloadHandlers?: ReturnType<typeof dialogPreloadHandlers>
}

export function NavbarSearchButton({ onOpenSearch, preloadHandlers }: NavbarSearchButtonProps) {
  const t = useTranslations()
  const isMac = useIsMac()
  const searchText = t('extracted.navbar.topbarActions.search_7f553822')
  const modifier = isMac
    ? t('extracted.navbar.topbarActions.text_70b4b62a')
    : t('extracted.navbar.topbarActions.ctrl_b075c3a0')
  // WCAG 2.5.3 requires the visible label, in this DOM order, inside the accessible name.
  const accessibleName = `${searchText} ${modifier} K, ${t('extracted.navbar.topbarActions.openSearch_50ce48b9')}`

  return (
    <Button
      variant='ghost'
      size='touch'
      data-pw='navbar-search-button'
      className='group relative min-w-11 max-w-sm flex-none justify-center p-0 hover:bg-transparent sm:h-8 sm:flex-1 sm:justify-start sm:p-0'
      aria-label={accessibleName}
      {...preloadHandlers}
      onClick={onOpenSearch}
    >
      <span
        data-pw='navbar-search-shell'
        className='flex h-8 w-8 min-w-0 items-center justify-center rounded-md sm:w-auto sm:flex-1 sm:justify-start border border-input bg-background px-3 text-sm text-muted-foreground shadow-sm transition-colors group-hover:bg-accent group-hover:text-accent-foreground'
      >
        <Search className='h-4 w-4 shrink-0 sm:mr-2' />
        <span
          data-pw='navbar-search-label'
          className='hidden truncate sm:inline'
        >
          {searchText}
        </span>
        <KbdGroup className='ml-auto hidden shrink-0 sm:inline-flex'>
          <Kbd>{modifier}</Kbd>
          {/* Flex layout drops this space visually. Axe still reads it, so Ctrl and K stay separate words. */}{' '}
          <Kbd>K</Kbd>
        </KbdGroup>
      </span>
    </Button>
  )
}

interface NavbarWriteButtonProps {
  onOpenWrite: () => void
  preloadHandlers?: ReturnType<typeof dialogPreloadHandlers>
}

export function NavbarWriteButton({ onOpenWrite, preloadHandlers }: NavbarWriteButtonProps) {
  const t = useTranslations()
  return (
    <Button
      variant='ghost'
      size='touchSm'
      aria-label={t('extracted.navbar.topbarActions.write_3f00927a')}
      data-pw='navbar-write-button'
      {...preloadHandlers}
      onClick={onOpenWrite}
    >
      <PenSquare className='h-4 w-4 sm:mr-2' />
      <span className='hidden sm:inline'>{t('extracted.navbar.topbarActions.write_3f00927a')}</span>
    </Button>
  )
}
