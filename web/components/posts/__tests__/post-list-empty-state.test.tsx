import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { createTranslator } from '@ts-shared/ui-messages'
import { postRouteConfigs } from '@/lib/route-configs'
import { catalogTreeForLocale } from '@ts-shared/ui-messages/load-catalog-json'
import { PostListEmptyState } from '../post-list-empty-state'

const t = createTranslator('es', catalogTreeForLocale('es'))

describe('PostListEmptyState', () => {
  it('invites a member to write the first post, in their language', () => {
    render(
      <PostListEmptyState
        config={postRouteConfigs.reviews}
        isAuthenticated
        hasSearch={false}
        t={t}
      />,
    )
    expect(screen.getByText('Aún no hay reseñas')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Crear reseña' })).toHaveAttribute(
      'href',
      '/reviews/create',
    )
  })

  it('keeps the template of a filtered list on the create button', () => {
    render(
      <PostListEmptyState
        config={postRouteConfigs.experiences}
        isAuthenticated
        hasSearch={false}
        createHref='/experiences/create?template=employer'
        t={t}
      />,
    )
    expect(screen.getByRole('link')).toHaveAttribute(
      'href',
      '/experiences/create?template=employer',
    )
  })

  it('asks a visitor to sign in first', () => {
    render(
      <PostListEmptyState
        config={postRouteConfigs.discussions}
        isAuthenticated={false}
        hasSearch={false}
        t={t}
      />,
    )
    expect(screen.getByText('Inicia sesión para compartir una discusión.')).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute(
      'href',
      '/login?next=%2Fdiscussions%2Fcreate',
    )
  })

  it('keeps the template of a filtered list on the sign-in button', () => {
    render(
      <PostListEmptyState
        config={postRouteConfigs.experiences}
        isAuthenticated={false}
        hasSearch={false}
        createHref='/experiences/create?template=employer'
        t={t}
      />,
    )
    expect(screen.getByRole('link', { name: 'Iniciar sesión' })).toHaveAttribute(
      'href',
      '/login?next=%2Fexperiences%2Fcreate%3Ftemplate%3Demployer',
    )
  })

  it('suggests other filters when a search finds nothing or the type has no form', () => {
    const suggestion = t('extracted.posts.postList.tryAdjustingYourSearchOrFilters_54f7b4c2')
    const { rerender } = render(
      <PostListEmptyState
        config={postRouteConfigs.reviews}
        isAuthenticated
        hasSearch
        t={t}
      />,
    )
    expect(
      screen.getByText(t('extracted.webSearch.webSearchListClient.noResultsFound_7d7e3605')),
    ).toBeInTheDocument()
    expect(screen.getByText(suggestion)).toBeInTheDocument()
    rerender(
      <PostListEmptyState
        config={postRouteConfigs.articles}
        isAuthenticated
        hasSearch={false}
        t={t}
      />,
    )
    expect(
      screen.getByText(t('extracted.posts.postList.noPostsFound_3d0c20ef')),
    ).toBeInTheDocument()
    expect(screen.getByText(suggestion)).toBeInTheDocument()
  })
})
