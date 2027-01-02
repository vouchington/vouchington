'use client'

import Link from 'next/link'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { buildLoginHref } from '@/lib/auth/login-url'
import { useTranslations } from '@/lib/i18n/use-translations'
import { VouchLinkForm } from './vouch-link-form'

export function VouchLinkButton({
  loginReturnHref,
  onChange,
}: {
  loginReturnHref?: string
  onChange?: (urlId: string) => void
}) {
  const t = useTranslations()
  const [open, setOpen] = useState(false)
  const label = t('shared.webSearch.vouch.formLabel')
  if (loginReturnHref)
    return (
      <Button
        asChild
        size='touch'
      >
        <Link
          href={buildLoginHref({ next: loginReturnHref, intent: 'vote' })}
          prefetch={false}
          data-pw='vouch-link-login'
        >
          {label}
        </Link>
      </Button>
    )
  return (
    <Dialog
      open={open}
      onOpenChange={setOpen}
    >
      <DialogTrigger asChild>
        <Button
          size='touch'
          data-pw='vouch-link-open'
        >
          {label}
        </Button>
      </DialogTrigger>
      <DialogContent className='sm:max-w-md'>
        <DialogHeader>
          <DialogTitle>{label}</DialogTitle>
          <DialogDescription>{t('shared.webSearch.vouch.visibility')}</DialogDescription>
        </DialogHeader>
        <VouchLinkForm onChange={onChange} />
      </DialogContent>
    </Dialog>
  )
}
