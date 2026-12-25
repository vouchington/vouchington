'use client'

import { apiErrorText } from '@/lib/api/display-message'
import { useState, type ComponentProps } from 'react'
import dynamic from 'next/dynamic'
import { DialogLoadError } from '@/components/shared/dialog-load-error'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { toast } from 'sonner'

import { Button } from '@/components/ui/button'
import { SidebarTrigger } from '@/components/ui/sidebar'

import { cn } from '@/lib/utils'
import { logout } from '@/lib/auth/logout'
import { useAuth } from '@/lib/auth/context'
import { VouchaLogo } from '@/components/brand/voucha-logo'
import { ContentContainer } from '@/components/layout/content-container'
import { NavbarSearchButton, NavbarWriteButton } from './navbar/topbar-actions'
import {
  LazyCommandSearch,
  LazyKeyboardShortcutsDialog,
  searchPreloadHandlers,
  usePreloadNavbarDialogs,
  LazyWriteDialog,
  writePreloadHandlers,
} from './navbar/lazy-dialogs'
import { SignedInActions } from './navbar/signed-in-actions'
import { IntentSwitcher } from './navbar/intent-switcher'
import { useNavbarKeyboardShortcuts } from './navbar/use-keyboard-shortcuts'
import { usePageShortcuts } from './navbar/use-page-shortcuts'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ProfileMenuUser } from '@/lib/auth/client-auth-user'
import type { InboxButton as InboxButtonComponent } from '@/components/notifications/inbox-button'
import type { ProfileMenu as ProfileMenuComponent } from './navbar/profile-menu'

const InboxButton = dynamic<ComponentProps<typeof InboxButtonComponent>>(() =>
  import('@/components/notifications/inbox-button').then(m => m.InboxButton),
)
const ProfileMenu = dynamic<ComponentProps<typeof ProfileMenuComponent>>(() =>
  import('./navbar/profile-menu').then(m => m.ProfileMenu),
)
export function Navbar({
  onLoggedOut,
  profileMenuUser,
}: {
  onLoggedOut?: () => void
  profileMenuUser: ProfileMenuUser | null
}) {
  // SidebarTrigger visibility is CSS-driven via the sidebar wrapper's data-state attribute so
  // there is no SSR/hydration flip. At >=md viewports with data-state="expanded", the trigger slot
  // animates to zero width so the Vouchington logo slides into place instead of jumping.
  // has-[:focus-visible] restores the slot width when keyboard users tab to the trigger, whose ring is
  // inset because the slot clips it. At <md the trigger remains visible for the Sheet pattern.
  const t = useTranslations()
  const [searchOpen, setSearchOpen] = useState(false)
  const [writeOpen, setWriteOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const { currentUser } = useAuth()
  const isAuthenticated = currentUser !== null
  const showActions = currentUser !== null && profileMenuUser !== null
  const { push } = useRouter()
  const pathname = usePathname()

  async function handleLogout() {
    if (onLoggedOut) {
      onLoggedOut()
      return
    }
    try {
      await logout()
    } catch (err) {
      toast.error(apiErrorText(err, t('extracted.components.navbar.failedToLogOut_c746b6a2')))
    }
  }

  usePreloadNavbarDialogs(isAuthenticated)

  usePageShortcuts({ isAuthenticated, onOpenWrite: () => setWriteOpen(true), push })

  useNavbarKeyboardShortcuts({
    isAuthenticated,
    onOpenSearch: () => setSearchOpen(true),
    onOpenShortcuts: () => setShortcutsOpen(true),
    push,
  })

  return (
    <>
      <nav
        aria-label={t('extracted.components.navbar.main_eb814be3')}
        data-pw='navbar'
        className='sticky top-0 z-30 flex h-12 shrink-0 items-center border-b bg-background px-4'
      >
        <ContentContainer className='flex min-w-0 items-center gap-0'>
          <span
            className={cn(
              'mr-2 flex w-11 shrink-0 overflow-hidden transition-[width,margin-right] duration-300 ease-in-out',
              'md:group-data-[state=expanded]/sidebar-wrapper:mr-0 md:group-data-[state=expanded]/sidebar-wrapper:w-0',
              'md:group-data-[state=expanded]/sidebar-wrapper:has-[:focus-visible]:mr-2 md:group-data-[state=expanded]/sidebar-wrapper:has-[:focus-visible]:w-11',
            )}
          >
            <SidebarTrigger className='min-h-11 min-w-11 shrink-0 focus-visible:ring-inset' />
          </span>
          <Link
            prefetch={false}
            href='/'
            data-pw='navbar-logo'
            className='inline-flex min-h-11 shrink-0 items-center max-[374px]:min-w-11'
            aria-label={t('extracted.components.navbar.vouchaHome_ba04a93b')}
          >
            {/* Narrow phones show only the V, the first 24 of the logo's 126 units, so the buttons fit. */}
            <span className='overflow-hidden max-[374px]:w-4.5'>
              <VouchaLogo className='h-4.5 w-auto max-w-none lg:h-6' />
            </span>
          </Link>
          <IntentSwitcher variant='navbar' />
          {/* The row is right-aligned, so search moves as each later item is parsed. A streamed chunk
              can end inside it, so it is painted only once its end marker is here. */}
          <div className='flex min-w-0 flex-1 items-center justify-end gap-2 [&:not(:has(>[data-slot=actions-end]))]:invisible'>
            <NavbarSearchButton
              onOpenSearch={() => setSearchOpen(true)}
              preloadHandlers={searchPreloadHandlers}
            />

            {showActions ? (
              <SignedInActions
                inbox={<InboxButton userId={currentUser.id} />}
                profile={
                  <ProfileMenu
                    user={profileMenuUser}
                    onLogout={handleLogout}
                  />
                }
              >
                <NavbarWriteButton
                  onOpenWrite={() => setWriteOpen(true)}
                  preloadHandlers={writePreloadHandlers}
                />
              </SignedInActions>
            ) : pathname !== '/login' ? (
              <Button
                variant='ghost'
                size='touchSm'
                asChild
              >
                <Link
                  href='/login'
                  data-pw='navbar-signin-link'
                  prefetch={false}
                >
                  {t('extracted.components.navbar.signIn_bcc0bcc9')}
                </Link>
              </Button>
            ) : null}
            {/* Keep last and unconditional: without it the row stays invisible. */}
            <span
              data-slot='actions-end'
              hidden
            />
          </div>
        </ContentContainer>
      </nav>

      {searchOpen && (
        <ErrorBoundary fallback={<DialogLoadError onOpenChange={setSearchOpen} />}>
          <LazyCommandSearch
            open={searchOpen}
            onOpenChange={setSearchOpen}
            isAdmin={currentUser?.roles.includes('administrator') ?? false}
            isAuthenticated={isAuthenticated}
            onOpenShortcuts={() => {
              setSearchOpen(false)
              setShortcutsOpen(true)
            }}
          />
        </ErrorBoundary>
      )}

      {shortcutsOpen && (
        <ErrorBoundary fallback={<DialogLoadError onOpenChange={setShortcutsOpen} />}>
          <LazyKeyboardShortcutsDialog
            open={shortcutsOpen}
            onOpenChange={setShortcutsOpen}
          />
        </ErrorBoundary>
      )}

      {isAuthenticated && writeOpen && (
        <ErrorBoundary fallback={<DialogLoadError onOpenChange={setWriteOpen} />}>
          <LazyWriteDialog
            open={writeOpen}
            onOpenChange={setWriteOpen}
          />
        </ErrorBoundary>
      )}
    </>
  )
}
