import { createElement } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { UiLocale } from '@ts-shared/languages/ui-locales'
import { createTranslator } from '@ts-shared/ui-messages'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'

const { mockGetResolvedUiLocale } = vi.hoisted(() => ({
  mockGetResolvedUiLocale: vi.fn<() => Promise<UiLocale>>(),
}))

vi.mock(import('@/lib/i18n/get-resolved-ui-locale'), async importOriginal => ({
  ...(await importOriginal()),
  getResolvedUiLocale: mockGetResolvedUiLocale,
}))

vi.mock(import('@/lib/i18n/get-translations'), () => ({
  getTranslations: async () => {
    const locale = await mockGetResolvedUiLocale()
    return createTranslator(locale, catalogTreeForLocale(locale))
  },
}))

// The pages load these parts on demand, but only their titles are tested here.
vi.mock(import('@/components/communities/join-button'), () => ({
  default: () => createElement('span'),
}))
vi.mock(import('@/components/shared/follow-button'), () => ({
  FollowButton: () => createElement('span'),
}))
vi.mock(import('@/components/rss-feed-items/rss-feed-item-modal'), () => ({
  RssFeedItemModal: async () => null,
}))
vi.mock(import('@/components/shared/follower-share-actions'), () => ({
  FollowerShareActions: () => createElement('span'),
}))
vi.mock(import('@/components/lists/add-to-list-menu-item'), () => ({
  AddToListMenuItem: () => createElement('span', { hidden: true }),
}))

vi.mock(import('@/components/shared/report-menu-item'), () => ({
  ReportMenuItem: () => createElement('span'),
  ReportInlineButton: () => createElement('span'),
  ReportMenuKebab: () => createElement('span'),
}))
vi.mock(import('@/components/tags/add-tag-form'), () => ({
  AddTagForm: () => createElement('span'),
}))
vi.mock(import('@/components/shared/markdown-code-block-highlighter'), () => ({
  highlightCodeBlocks: vi
    .fn<typeof import('@/components/shared/markdown-code-block-highlighter').highlightCodeBlocks>()
    .mockResolvedValue(undefined),
}))

import { generateMetadata as communities } from '@/app/(communities)/communities/page'
import { generateMetadata as fediverse } from '@/app/(fediverse)/fediverse/page'
import { generateMetadata as podcastEpisodes } from '@/app/(podcasts)/podcast-episodes/page'
import { generateMetadata as podcasts } from '@/app/(podcasts)/podcasts/(list)/page'
import { generateMetadata as euNotice } from '@/app/(public)/copyright/eu-notices/new/page'
import { generateMetadata as copyright } from '@/app/(public)/copyright/page'
import { generateMetadata as domains } from '@/app/(topics)/domains/(list)/page'
import { generateMetadata as sources } from '@/app/(topics)/sources/page'
import { generateMetadata as webSearch } from '@/app/(topics)/web-search/page'
import { generateMetadata as videos } from '@/app/(videos)/videos/page'
import { generateMetadata as channels } from '@/app/channels/page'
import { generateMetadata as newsSources } from '@/app/news-sources/page'
import { generateMetadata as news } from '@/app/news/page'

const PAGES = {
  '/communities': communities,
  '/fediverse': fediverse,
  '/podcast-episodes': podcastEpisodes,
  '/podcasts': podcasts,
  '/copyright/eu-notices/new': euNotice,
  '/copyright': copyright,
  '/domains': domains,
  '/sources': sources,
  '/web-search': webSearch,
  '/videos': videos,
  '/channels': channels,
  '/news-sources': newsSources,
  '/news': news,
}

async function pageMetadata(locale: UiLocale) {
  mockGetResolvedUiLocale.mockResolvedValue(locale)
  return Promise.all(
    Object.entries(PAGES).map(async ([path, generate]) => [path, await generate()] as const),
  )
}

async function titles(locale: UiLocale) {
  const pages = await pageMetadata(locale)
  return Object.fromEntries(pages.map(([path, metadata]) => [path, metadata.title]))
}

describe('titles of the public list pages', () => {
  it.each([
    ['en', 'en_US'],
    ['es', 'es_ES'],
    ['fr', 'fr_FR'],
    ['pt', 'pt_BR'],
  ] as const)(
    'reach Open Graph with the locale and canonical URL in %s',
    async (locale, ogLocale) => {
      for (const [path, metadata] of await pageMetadata(locale)) {
        expect(metadata.openGraph).toMatchObject({ title: metadata.title, locale: ogLocale })
        expect(metadata.alternates?.canonical).toMatch(new RegExp(`${path}$`))
      }
    },
  )

  it('are in English', async () => {
    expect(await titles('en')).toMatchInlineSnapshot(`
      {
        "/channels": "Channels",
        "/communities": "Communities",
        "/copyright": "Copyright policy",
        "/copyright/eu-notices/new": "EU copyright notice",
        "/domains": "Domains",
        "/fediverse": "Fediverse",
        "/news": "News",
        "/news-sources": "News Sources",
        "/podcast-episodes": "Podcast Episodes",
        "/podcasts": "Podcasts",
        "/sources": "Sources",
        "/videos": "Videos",
        "/web-search": "Web Search",
      }
    `)
  })

  it('are in Spanish', async () => {
    expect(await titles('es')).toMatchInlineSnapshot(`
      {
        "/channels": "Canales",
        "/communities": "Comunidades",
        "/copyright": "Política de derechos de autor",
        "/copyright/eu-notices/new": "Aviso de derechos de autor de la UE",
        "/domains": "Dominios",
        "/fediverse": "Fediverse",
        "/news": "Noticias",
        "/news-sources": "Fuentes de noticias",
        "/podcast-episodes": "Episodios de podcasts",
        "/podcasts": "Podcasts",
        "/sources": "Fuentes",
        "/videos": "Videos",
        "/web-search": "Búsqueda web",
      }
    `)
  })

  it('are in French', async () => {
    expect(await titles('fr')).toMatchInlineSnapshot(`
      {
        "/channels": "Chaînes",
        "/communities": "Communautés",
        "/copyright": "Politique de droit d’auteur",
        "/copyright/eu-notices/new": "Avis de droit d’auteur de l’UE",
        "/domains": "Domaines",
        "/fediverse": "Fediverse",
        "/news": "Actualités",
        "/news-sources": "Sources d'actualités",
        "/podcast-episodes": "Épisodes de podcast",
        "/podcasts": "Podcasts",
        "/sources": "Sources",
        "/videos": "Vidéos",
        "/web-search": "Recherche web",
      }
    `)
  })

  it('are in Portuguese', async () => {
    expect(await titles('pt')).toMatchInlineSnapshot(`
      {
        "/channels": "Canais",
        "/communities": "Comunidades",
        "/copyright": "Política de direitos autorais",
        "/copyright/eu-notices/new": "Aviso de direitos autorais da UE",
        "/domains": "Domínios",
        "/fediverse": "Fediverse",
        "/news": "Notícias",
        "/news-sources": "Fontes de notícias",
        "/podcast-episodes": "Episódios de podcast",
        "/podcasts": "Podcasts",
        "/sources": "Fontes",
        "/videos": "Vídeos",
        "/web-search": "Busca na web",
      }
    `)
  })
})
