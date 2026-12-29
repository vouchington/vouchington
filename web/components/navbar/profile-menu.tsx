'use client'

import { useState } from 'react'
import Link from 'next/link'
import { Gift, LayoutTemplate, LogOut, SlidersHorizontal, User, UserCog } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { UserAvatar } from '@/components/shared/user-avatar'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { ProfileMenuUser } from '@/lib/auth/client-auth-user'

interface ProfileMenuProps {
  onLogout: () => void
  user: ProfileMenuUser
}

export function ProfileMenu({ onLogout, user }: ProfileMenuProps) {
  const t = useTranslations()
  const didHydrate = useDidHydrate()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const [isTooltipOpen, setIsTooltipOpen] = useState(false)
  const initials = user.avatarLabel.slice(0, 2).toUpperCase()
  const openProfileMenu = t('extracted.navbar.profileMenu.openProfileMenu_4a239d3d')
  // WCAG 2.5.3 requires the visible initials inside the accessible name.
  const accessibleName = initials ? `${initials}, ${openProfileMenu}` : openProfileMenu

  return (
    <TooltipProvider delayDuration={0}>
      {/* The menu opens on press, before the tooltip's timer ends, so the tooltip could open over it. */}
      <Tooltip
        open={isTooltipOpen && !isMenuOpen}
        onOpenChange={setIsTooltipOpen}
      >
        <DropdownMenu
          open={isMenuOpen}
          onOpenChange={open => {
            setIsMenuOpen(open)
            setIsTooltipOpen(false)
          }}
        >
          <TooltipTrigger asChild>
            <DropdownMenuTrigger asChild>
              <Button
                disabled={!didHydrate}
                variant='ghost'
                size='icon'
                data-pw='navbar-profile-menu-button'
                className='rounded-full'
                aria-label={accessibleName}
              >
                <Avatar className='h-8 w-8'>
                  <AvatarFallback className='bg-muted text-xs'>{initials}</AvatarFallback>
                </Avatar>
              </Button>
            </DropdownMenuTrigger>
          </TooltipTrigger>
          <DropdownMenuContent
            align='end'
            className='w-48'
          >
            <DropdownMenuItem asChild>
              <Link
                href={user.href}
                data-pw='profile-menu-current-user'
                prefetch={false}
              >
                <UserAvatar
                  profileImagePlacement={user.profileImagePlacement}
                  username={user.avatarLabel}
                  size='sm'
                />
                <span className='truncate font-medium'>{user.displayLabel}</span>
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Link
                href='/my/profile'
                data-pw='profile-menu-profile'
                prefetch={false}
              >
                <User />
                {t('extracted.navbar.profileMenu.profile_d696a35b')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href='/my/identity'
                data-pw='profile-menu-identity'
                prefetch={false}
              >
                <UserCog />
                {t('extracted.navbar.profileMenu.identity_999f23fc')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href='/my/preferences'
                data-pw='profile-menu-preferences'
                prefetch={false}
              >
                <SlidersHorizontal />
                {t('extracted.navbar.profileMenu.preferences_66962f72')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href='/my/landing-pages'
                prefetch={false}
              >
                <LayoutTemplate />
                {t('extracted.navbar.profileMenu.landingPages_6e8d0e5d')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild>
              <Link
                href='/my/referrals'
                prefetch={false}
              >
                <Gift />
                {t('extracted.navbar.profileMenu.referrals_76ffc344')}
              </Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              data-pw='profile-menu-signout'
              onClick={onLogout}
            >
              <LogOut />
              {t('extracted.navbar.profileMenu.signOut_48f0d3d3')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <TooltipContent>{t('extracted.navbar.profileMenu.profileMenu_d8c8a6b2')}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
