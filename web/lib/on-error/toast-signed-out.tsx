import Link from 'next/link'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { getErrorTranslator } from '@/lib/api/error-translator'
import { buildLoginHref } from '@/lib/auth/login-url'

/** Links to the sign-in page in a new tab, so that what the person wrote stays on this one. */
export function toastSignedOut(message: string): void {
  const translate = getErrorTranslator()
  toast.error(message, {
    duration: 15_000,
    action: translate && (
      <Button
        asChild
        size='touchSm'
      >
        <Link
          href={buildLoginHref()}
          target='_blank'
          rel='noopener noreferrer'
          prefetch={false}
        >
          {translate('extracted.routes.topicReferralFactories.signIn_bfd402b2')}
        </Link>
      </Button>
    ),
  })
}
