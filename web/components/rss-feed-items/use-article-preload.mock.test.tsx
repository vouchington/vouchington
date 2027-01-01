import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import Link from 'next/link'
import { describe, expect, it, vi } from 'vitest'
import { RssItemRoute } from './rss-item-navigation'

const rendererLoaded = vi.hoisted(() => vi.fn<() => void>())
vi.mock(import('./stepped-rss-article'), () => {
  rendererLoaded()
  return { RssArticle: () => <div /> }
})

describe('useArticlePreload', () => {
  it('loads the article view when the reader points at an article link', async () => {
    render(
      <>
        <Link href='/news'>News</Link>
        <Link href='/news?rss_item=first'>Article</Link>
        <RssItemRoute />
      </>,
    )
    fireEvent.pointerOver(screen.getByText('News'))
    expect(rendererLoaded).not.toHaveBeenCalled()
    fireEvent.pointerOver(screen.getByText('Article'))
    await waitFor(() => expect(rendererLoaded).toHaveBeenCalledOnce())
  })
})
