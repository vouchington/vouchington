import { render, screen } from '@testing-library/react'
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

  it('contains representative site and content links', () => {
    vi.useFakeTimers()
    vi.setSystemTime(proofNow)
    render(<SidebarSiteFooter />)

    const footer = screen.getByRole('contentinfo')
    expect(footer).toContainElement(screen.getByRole('link', { name: 'About' }))
    expect(footer).toContainElement(screen.getByRole('link', { name: 'Copyright' }))
    expect(footer).toContainElement(screen.getByRole('link', { name: 'Stories' }))
    expect(footer).toHaveTextContent(`${proofNow.getFullYear()} Vouchington`)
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

    expect(screen.getAllByRole('link').map(link => link.textContent)).toEqual([
      'Planes',
      'Soporte',
      'Atajos',
      'Acerca de',
      'Términos',
      'Privacidad',
      'Normas de la comunidad',
      'Derechos de autor',
      'Agente designado',
      'Política de infractores reincidentes',
      'Cookies',
      'Explorar',
      'Historias',
      'Discusiones',
      'Experiencias',
      'Reseñas',
      'Entradas de blog',
      'Dominios',
    ])
  })
})
