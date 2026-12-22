import { act, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { previewMarkdown } from '@/lib/api/client/markdown'
import { useCommentReplyPreview } from '../use-comment-reply-preview'

vi.mock(import('@/lib/api/client/markdown'), () => ({
  previewMarkdown: vi.fn<VitestLooseMock>(),
}))

function Preview({ message }: { message: string }) {
  const { previewHtml } = useCommentReplyPreview(true, 'reply', () => message)
  return <output>{previewHtml}</output>
}

describe('Comment reply preview', () => {
  it('keeps the pending preview and reports failure in the latest language', async () => {
    vi.useFakeTimers()
    try {
      const request = Promise.withResolvers<Awaited<ReturnType<typeof previewMarkdown>>>()
      vi.mocked(previewMarkdown).mockReturnValue(request.promise)
      const view = render(<Preview message='Unavailable' />)
      await act(() => vi.advanceTimersByTimeAsync(200))
      view.rerender(<Preview message='Indisponible' />)
      await act(() => vi.advanceTimersByTimeAsync(200))
      expect(previewMarkdown).toHaveBeenCalledTimes(1)
      await act(async () => request.reject(new Error('offline')))
      expect(screen.getByRole('status')).toHaveTextContent('Indisponible')
    } finally {
      vi.useRealTimers()
    }
  })
})
