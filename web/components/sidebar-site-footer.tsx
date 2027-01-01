/* oxlint-disable no-mistakes/playwright-literals -- Footer IDs come from static link data; ast-grep still bans inline calls in data-pw. */
'use client'

import { useId, useState, type ToggleEvent } from 'react'
import Link from 'next/link'
import { ChevronDown } from 'lucide-react'
import { ExternalLink } from '@/components/ui/external-link'
import { getFooterLinkGroups, getFooterPrimaryLinks, type FooterLink } from './footer-links'
import { useTranslations } from '@/lib/i18n/use-translations'

const LINK_CLASS_NAME =
  'inline-flex min-h-6 items-center px-2 hover:text-foreground max-md:min-h-11'

function FooterLinkItem({ link }: { link: FooterLink }) {
  if (link.href.startsWith('https://')) {
    return (
      <ExternalLink
        href={link.href}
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
      className='flex flex-wrap gap-x-1'
    >
      {links.map(link => (
        <li key={link.href}>
          <FooterLinkItem link={link} />
        </li>
      ))}
    </ul>
  )
}

function revealOpenedLinks({ currentTarget }: ToggleEvent<HTMLDetailsElement>) {
  if (currentTarget.open) {
    // The slot also holds the toggle. Nearest shows all of it, or its top when too tall.
    currentTarget.closest('[data-slot=footer-more]')?.scrollIntoView({ block: 'nearest' })
  }
}

// A native <details> keeps the collapsed links in the server HTML for crawlers and works before
// hydration. The groups open below the toggle, so a footer taller than the sidebar overflows
// under the toggle instead of pushing it out of view.
function FooterMore() {
  const t = useTranslations()
  const id = useId()
  return (
    <details
      className='group'
      onToggle={revealOpenedLinks}
    >
      <summary
        data-pw='sidebar-footer-more-toggle'
        className='absolute top-0 right-0 flex min-h-6 cursor-pointer list-none items-center gap-1 rounded-sm px-2 hover:text-foreground max-md:min-h-11 [&::-webkit-details-marker]:hidden'
      >
        <span className='group-open:hidden'>{t('shared.footer.more')}</span>
        <span className='hidden group-open:inline'>{t('shared.footer.less')}</span>
        <ChevronDown
          aria-hidden='true'
          className='size-3.5 group-open:rotate-180'
        />
      </summary>
      <div className='flex flex-col gap-2 pt-1'>
        <hr className='mx-2 border-border' />
        {getFooterLinkGroups(t).map(group => (
          <div key={group.id}>
            <p
              id={`${id}-${group.id}`}
              className='px-2 font-medium text-foreground'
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
  // footer moves every visible row upward as the remaining HTML arrives. Wait for the element after
  // the summary: a <details> without its summary shows a default one, which takes a row.
  // Use gap because space-y adds a trailing margin until the parser sees </footer>.
  return (
    <footer
      data-pw='sidebar-site-footer'
      className='flex flex-col gap-1 px-2 py-1 text-xs text-muted-foreground [&:not(:has(summary+div))]:hidden'
    >
      <FooterLinkList links={getFooterPrimaryLinks(t)} />
      <div
        data-slot='footer-more'
        className='relative'
      >
        <p
          suppressHydrationWarning
          className='flex min-h-6 items-center pr-18 pl-2 max-md:min-h-11'
        >
          {t('shared.footer.copyrightLine', { year })}
        </p>
        <FooterMore />
      </div>
    </footer>
  )
}
