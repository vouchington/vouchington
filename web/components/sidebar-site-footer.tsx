/* oxlint-disable no-mistakes/playwright-literals -- Footer IDs come from static link data; ast-grep still bans inline calls in data-pw. */
'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { ChevronUp } from 'lucide-react'
import { ExternalLink } from '@/components/ui/external-link'
import { getFooterLinkGroups, getFooterPrimaryLinks, type FooterLink } from './footer-links'
import { useTranslations } from '@/lib/i18n/use-translations'

const LINK_CLASS_NAME =
  'inline-flex min-h-6 items-center px-1 hover:text-foreground max-md:min-h-11'

function FooterLinkItem({ link }: { link: FooterLink }) {
  if (link.href.startsWith('https://')) {
    return (
      <ExternalLink
        href={link.href}
        rel='noopener'
        className={LINK_CLASS_NAME}
        data-pw={link.dataPw}
      >
        {link.label}
      </ExternalLink>
    )
  }
  return (
    <Link
      href={link.href}
      prefetch={false}
      className={LINK_CLASS_NAME}
      data-pw={link.dataPw}
    >
      {link.label}
    </Link>
  )
}

function FooterLinkList({
  links,
  labelledBy,
}: {
  links: readonly FooterLink[]
  labelledBy?: string
}) {
  return (
    <ul
      aria-labelledby={labelledBy}
      className='flex flex-wrap gap-x-3'
    >
      {links.map(link => (
        <li key={link.href}>
          <FooterLinkItem link={link} />
        </li>
      ))}
    </ul>
  )
}

// A native <details> keeps the collapsed links in the server HTML for crawlers and works before
// hydration. Its summary is pinned to the copyright row, so the groups open upward while the
// toggle stays under the pointer.
function FooterMore() {
  const t = useTranslations()
  const id = useId()
  return (
    <details
      data-pw='sidebar-footer-more'
      className='group'
    >
      <summary
        data-pw='sidebar-footer-more-toggle'
        className='absolute right-2 bottom-1 flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-sm px-1 hover:text-foreground max-md:min-h-11 [&::-webkit-details-marker]:hidden'
      >
        <span className='group-open:hidden'>{t('shared.footer.more')}</span>
        <span className='hidden group-open:inline'>{t('shared.footer.less')}</span>
        <ChevronUp
          aria-hidden='true'
          className='size-3.5 group-open:rotate-180'
        />
      </summary>
      <div className='flex flex-col gap-2 border-b pb-2'>
        {getFooterLinkGroups(t).map(group => (
          <div key={group.id}>
            <p
              id={`${id}-${group.id}`}
              className='px-1 font-medium text-foreground'
            >
              {group.label}
            </p>
            <FooterLinkList
              links={group.links}
              labelledBy={`${id}-${group.id}`}
            />
          </div>
        ))}
      </div>
    </details>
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
      className='relative flex flex-col gap-1 px-2 py-1 text-xs text-muted-foreground [&:not(:has(>[data-slot=copyright]:not(:empty)))]:hidden'
    >
      <FooterMore />
      <FooterLinkList links={getFooterPrimaryLinks(t)} />
      <div
        data-slot='copyright'
        suppressHydrationWarning
        className='flex min-h-6 items-center px-1 pr-16 max-md:min-h-11'
      >
        {t('shared.footer.copyrightLine', { year })}
      </div>
    </footer>
  )
}
