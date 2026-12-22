import type { ReactNode } from 'react'
import Link from 'next/link'
import { Bell, Mail, User } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ErrorBoundary } from '@/components/ui/error-boundary'
import { useTranslations } from '@/lib/i18n/use-translations'

export function SignedInActions({
  inbox,
  profile,
  children,
}: {
  inbox: ReactNode
  profile: ReactNode
  children: ReactNode
}) {
  const t = useTranslations()
  return (
    <>
      <Button
        variant='ghost'
        size='touchSm'
        asChild
        className='hidden md:inline-flex'
      >
        <Link
          href='/messages'
          data-pw='navbar-messages-link'
          prefetch={false}
          aria-label={t('extracted.components.navbar.messages_04d7b483')}
        >
          <Mail className='size-4' />
        </Link>
      </Button>
      <ErrorBoundary
        fallback={
          <Button
            variant='ghost'
            size='touchSm'
            asChild
          >
            <Link
              href='/my/notifications'
              prefetch={false}
              aria-label={t('extracted.notifications.inboxButton.inbox_94835ea2')}
            >
              <Bell className='size-4' />
            </Link>
          </Button>
        }
      >
        {inbox}
      </ErrorBoundary>
      {children}
      <ErrorBoundary
        fallback={
          <Button
            variant='ghost'
            size='touchSm'
            asChild
          >
            <Link
              href='/my/profile'
              prefetch={false}
              aria-label={t('extracted.navbar.profileMenu.profile_d696a35b')}
            >
              <User className='size-4' />
            </Link>
          </Button>
        }
      >
        {profile}
      </ErrorBoundary>
      {/* Keep last: the navbar row stays invisible until the parser reaches it. */}
      <span
        data-slot='actions-end'
        hidden
      />
    </>
  )
}
