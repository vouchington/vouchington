/* oxlint-disable no-mistakes/playwright-literals -- Footer IDs come from static link data; ast-grep still bans inline calls in data-pw. */
'use client'

import { useState } from 'react'
import Link from 'next/link'
import { getFooterContentLinks, getFooterSiteLinks, type FooterLink } from './footer-links'
import { useTranslations } from '@/lib/i18n/use-translations'

function FooterLinks({ links }: { links: readonly FooterLink[] }) {
  return (
    <>
      {links.map(link => (
        <Link
          key={link.href}
          href={link.href}
          prefetch={false}
          className='inline-flex min-h-6 items-center px-1 hover:text-foreground max-md:min-h-11'
          data-pw={link.dataPw}
        >
          {link.label}
        </Link>
      ))}
    </>
  )
}

function readCopyrightYear(): number {
  return new Date().getFullYear()
}

export function SidebarSiteFooter() {
  const t = useTranslations()
  // Captured once per mount; the year has no later update, so the setter stays unused.
  // oxlint-disable-next-line react/hook-use-state -- omitting the unused setter
  const [year] = useState(readCopyrightYear)
  // A streamed chunk can end inside the links. Painting a partial bottom-aligned
  // footer moves every visible row upward as the remaining HTML arrives.
  // Use gap because space-y adds a trailing margin until the parser sees </footer>.
  return (
    <footer
      data-pw='sidebar-site-footer'
      className='flex flex-col gap-1 px-2 py-1 text-xs text-muted-foreground [&:not(:has(>[data-slot=copyright]:not(:empty)))]:hidden'
    >
      <div className='flex flex-wrap gap-x-3 gap-y-1'>
        <FooterLinks links={getFooterSiteLinks(t)} />
      </div>
      <div className='flex flex-wrap gap-x-3 gap-y-1'>
        <FooterLinks links={getFooterContentLinks(t)} />
      </div>
      <div
        data-slot='copyright'
        suppressHydrationWarning
      >
        {t('extracted.components.sidebarSiteFooter.yearVouchaAllRightsReserved_6dbfae4a', {
          year,
        })}
      </div>
    </footer>
  )
}
