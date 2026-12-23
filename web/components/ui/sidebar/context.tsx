'use client'

import * as React from 'react'
import { usePathname } from 'next/navigation'

import { cn } from '@/lib/utils'
import { TooltipProvider } from '@/components/ui/tooltip'

const SIDEBAR_COOKIE_NAME = 'sidebar_state'
const SIDEBAR_COOKIE_MAX_AGE = 60 * 60 * 24 * 7
const SIDEBAR_WIDTH = '16rem'
const SIDEBAR_WIDTH_MOBILE = '18rem'
const SIDEBAR_WIDTH_ICON = '3rem'
const SIDEBAR_KEYBOARD_SHORTCUT = '/'

interface SidebarContextProps {
  state: 'expanded' | 'collapsed'
  open: boolean
  setOpen: (open: boolean) => void
  openMobile: boolean
  setOpenMobile: (open: boolean) => void
  toggleSidebar: () => void
}

const SidebarContext = React.createContext<SidebarContextProps | null>(null)

function getIsMobile() {
  return window.matchMedia('(max-width: 767px)').matches
}

function subscribeToMobileChanges(onStoreChange: () => void) {
  const mediaQuery = window.matchMedia('(max-width: 767px)')
  mediaQuery.addEventListener('change', onStoreChange)
  return () => mediaQuery.removeEventListener('change', onStoreChange)
}

function getServerIsMobile() {
  return false
}

/**
 * False on the server and during hydration, so a phone re-renders right after. Call this where the
 * value is rendered, never in SidebarProvider: a context change at that moment makes React discard
 * server HTML that has not hydrated yet.
 */
function useIsMobile() {
  return React.useSyncExternalStore(subscribeToMobileChanges, getIsMobile, getServerIsMobile)
}

function useSidebar() {
  const context = React.use(SidebarContext)
  if (!context) {
    throw new Error('useSidebar must be used within a SidebarProvider.')
  }

  return context
}

function SidebarProvider({
  defaultOpen = true,
  open: openProp,
  onOpenChange: setOpenProp,
  className,
  style,
  children,
  ref,
  ...props
}: React.ComponentProps<'div'> & {
  defaultOpen?: boolean
  open?: boolean
  onOpenChange?: (open: boolean) => void
  ref?: React.Ref<HTMLDivElement>
}) {
  const [openMobile, setOpenMobile] = React.useState(false)

  // Navigating from inside the mobile sheet must close it: the modal sheet keeps the rest of the
  // page aria-hidden while open, so the new page would stay hidden behind it.
  const pathname = usePathname()
  const [sheetPathname, setSheetPathname] = React.useState(pathname)
  if (pathname !== sheetPathname) {
    setSheetPathname(pathname)
    setOpenMobile(false)
  }

  // This is the internal state of the sidebar.
  // We use openProp and setOpenProp for control from outside the component.
  const [openState, setOpenState] = React.useState(defaultOpen)
  const open = openProp ?? openState
  const setOpen = React.useCallback(
    (value: boolean | ((value: boolean) => boolean)) => {
      const nextOpen = typeof value === 'function' ? value(open) : value
      if (setOpenProp) {
        setOpenProp(nextOpen)
      } else {
        setOpenState(nextOpen)
      }

      // This sets the cookie to keep the sidebar state.
      document.cookie = `${SIDEBAR_COOKIE_NAME}=${nextOpen}; path=/; max-age=${SIDEBAR_COOKIE_MAX_AGE}`
    },
    [open, setOpenProp],
  )

  // Helper to toggle the sidebar.
  const toggleSidebar = React.useCallback(() => {
    if (getIsMobile()) {
      setOpenMobile(prev => !prev)
    } else {
      setOpen(prev => !prev)
    }
  }, [setOpen])

  // Adds a keyboard shortcut to toggle the sidebar.
  React.useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === SIDEBAR_KEYBOARD_SHORTCUT && (event.metaKey || event.ctrlKey)) {
        event.preventDefault()
        toggleSidebar()
      }
    }

    // ast-grep-ignore: web-page-wide-keydown-uses-shared-check -- needs Ctrl or Cmd
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [toggleSidebar])

  // We add a state so that we can do data-state="expanded" or "collapsed".
  // This makes it easier to style the sidebar with Tailwind classes.
  const state = open ? 'expanded' : 'collapsed'

  const contextValue: SidebarContextProps = React.useMemo(
    () => ({ state, open, setOpen, openMobile, setOpenMobile, toggleSidebar }),
    [state, open, setOpen, openMobile, setOpenMobile, toggleSidebar],
  )

  return (
    <SidebarContext.Provider value={contextValue}>
      <TooltipProvider delayDuration={0}>
        <div
          style={
            {
              '--sidebar-width': SIDEBAR_WIDTH,
              '--sidebar-width-icon': SIDEBAR_WIDTH_ICON,
              ...style,
            } as React.CSSProperties
          }
          data-state={state}
          className={cn(
            'group/sidebar-wrapper flex min-h-svh w-full has-[[data-variant=inset]]:bg-sidebar',
            className,
          )}
          ref={ref}
          {...props}
        >
          {children}
        </div>
      </TooltipProvider>
    </SidebarContext.Provider>
  )
}

export { SIDEBAR_WIDTH_MOBILE, SidebarProvider, useIsMobile, useSidebar }
