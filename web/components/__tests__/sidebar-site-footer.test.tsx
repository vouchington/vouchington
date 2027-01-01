import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { UiLocaleProvider } from '@/lib/i18n/ui-locale-provider'
import { mergeMessages } from '@/lib/i18n/use-translations'
import { esMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { SidebarSiteFooter } from '../sidebar-site-footer'

const proofNow = new Date(process.env.VOUCH_PROOF_NOW ?? '2026-10-31T12:00:00.000Z')

describe('SidebarSiteFooter', () => {
  afterEach(() => {
    vi.useRealTimers()
  })

  it('keeps only the main links outside the collapsed section', () => {
    vi.useFakeTimers()
    vi.setSystemTime(proofNow)
    render(<SidebarSiteFooter />)

    const footer = screen.getByRole('contentinfo')
    const more = screen.getByRole('group')
    expect(more).not.toHaveAttribute('open')
    expect(
      [...footer.querySelectorAll('a')]
        .filter(link => !more.contains(link))
        .map(link => link.textContent),
    ).toEqual(['About', 'Support', 'Terms', 'Privacy'])
    expect(footer).toHaveTextContent(`© ${proofNow.getFullYear()} Vouchington`)
  })

  it('keeps the grouped links in the HTML while collapsed', () => {
    render(<SidebarSiteFooter />)

    const more = screen.getByRole('group')
    expect(
      [...more.querySelectorAll('ul')].map(list => list.getAttribute('aria-labelledby')),
    ).toEqual([...more.querySelectorAll('p')].map(heading => heading.id))
    for (const href of [
      '/explore',
      '/stories',
      '/copyright',
      '/copyright/designated-agent',
      '/copyright/repeat-infringer-policy',
    ]) {
      expect(more.querySelector(`a[href="${href}"]`)).not.toBeNull()
    }
  })

  it('scrolls the toggle and its links into view on open, but not on close', () => {
    const scrollIntoView = vi.fn<(options: ScrollIntoViewOptions) => void>()
    render(<SidebarSiteFooter />)

    const more = screen.getByRole('group')
    const slot = more.closest('[data-slot=footer-more]')
    if (!slot) throw new Error('The toggle is outside its slot')
    slot.scrollIntoView = scrollIntoView
    more.setAttribute('open', '')
    fireEvent(more, new Event('toggle'))
    expect(scrollIntoView).toHaveBeenCalledExactlyOnceWith({ block: 'nearest' })

    more.removeAttribute('open')
    fireEvent(more, new Event('toggle'))
    expect(scrollIntoView).toHaveBeenCalledOnce()
  })

  it('links to the public GitHub repository in a new tab', () => {
    render(<SidebarSiteFooter />)

    const link = screen.getByRole('link', { name: 'GitHub', hidden: true })
    expect(link).toHaveAttribute('href', 'https://github.com/vouchington/vouchington')
    expect(link).toHaveAttribute('target', '_blank')
    expect(link).toHaveAttribute('rel', 'nofollow noopener noreferrer')
  })

  it('links support to the public support email address', () => {
    render(<SidebarSiteFooter />)

    expect(screen.getByRole('link', { name: 'Support' })).toHaveAttribute(
      'href',
      'mailto:support@voucha.ai',
    )
  })

  it('names every link in the chosen language', () => {
    mergeMessages('es', esMessages)
    render(
      <UiLocaleProvider uiLocale='es'>
        <SidebarSiteFooter />
      </UiLocaleProvider>,
    )

    expect(
      [...screen.getByRole('contentinfo').querySelectorAll('a')].map(link => link.textContent),
    ).toEqual([
      'Acerca de',
      'Soporte',
      'Términos',
      'Privacidad',
      'Planes',
      'Atajos',
      'GitHub',
      'Explorar',
      'Historias',
      'Discusiones',
      'Experiencias',
      'Reseñas',
      'Entradas de blog',
      'Dominios',
      'Normas de la comunidad',
      'Cookies',
      'Política de derechos de autor',
      'Agente designado',
      'Política de infractores reincidentes',
    ])
  })
})
