import * as events from '@/lib/api/client/events'
import { fireEvent, render } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { VideoEmbed } from '../video-embed'

vi.mock(import('next/image'), () => {
  const Img = 'img' as const

  return {
    default: ({ src, alt }: { src: string; alt: string }) => (
      <Img
        src={src}
        alt={alt}
      />
    ),
  } as unknown as typeof import('next/image')
})

describe('VideoEmbed', () => {
  it('renders play button before expansion', () => {
    const { getByRole } = render(
      <VideoEmbed
        platform='youtube'
        playerUrl='https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
        title='Test Video'
      />,
    )
    expect(getByRole('button', { name: /play test video/i })).toBeInTheDocument()
  })

  it('renders iframe with allow-same-origin in sandbox after clicking play', () => {
    const { getByRole, getByTitle } = render(
      <VideoEmbed
        platform='youtube'
        playerUrl='https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ'
        title='Test Video'
      />,
    )
    fireEvent.click(getByRole('button', { name: /play test video/i }))
    const iframe = getByTitle('Test Video') as HTMLIFrameElement
    const sandbox = iframe.getAttribute('sandbox') ?? ''
    expect(sandbox).toContain('allow-same-origin')
    expect(sandbox).toContain('allow-scripts')
    expect(iframe.getAttribute('src')).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ')
  })

  it('does not reconstruct playback when the API authoritatively returns no player URL', () => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='youtube'
        playerUrl={null}
        title='External-only video'
        itemUrl='https://www.youtube.com/watch?v=abc123'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on youtube/i })).toBeInTheDocument()
  })

  it('renders external link fallback for untrusted platform', () => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='dailymotion'
        title='Test Video'
        itemUrl='https://www.dailymotion.com/video/abc123'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on dailymotion/i })).toBeInTheDocument()
  })

  it('names the external link by its host when the platform is unknown', () => {
    const { getByRole } = render(
      <VideoEmbed
        title='Test Video'
        itemUrl='https://www.example.com/watch/abc123'
      />,
    )
    expect(getByRole('link', { name: 'Watch on example.com' })).toBeInTheDocument()
  })

  it('renders external link fallback for peertube (trusted but no embed URL)', () => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='peertube'
        title='Test Video'
        itemUrl='https://peertube.example.com/videos/watch/some-video-id'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on peertube/i })).toBeInTheDocument()
  })

  it('renders an external link fallback for an unsafe API player URL', () => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='youtube'
        playerUrl='javascript:alert(1)'
        title='Test Video'
        itemUrl='https://www.youtube.com/watch?v=abc123'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on youtube/i })).toBeInTheDocument()
  })

  it('rejects a player URL that does not match its normalized platform', () => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='vimeo'
        playerUrl='https://www.youtube-nocookie.com/embed/abc123'
        title='Test Video'
        itemUrl='https://vimeo.com/123'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on vimeo/i })).toBeInTheDocument()
  })

  it.each([
    'https://user@www.youtube-nocookie.com/embed/abc123',
    'https://www.youtube-nocookie.com:443/embed/abc123',
    'https://www.youtube-nocookie.com:8443/embed/abc123',
  ])('rejects player authority decorations: %s', playerUrl => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='youtube'
        playerUrl={playerUrl}
        title='Test Video'
        itemUrl='https://www.youtube.com/watch?v=abc123'
      />,
    )
    expect(queryByRole('button', { name: /play/i })).toBeNull()
    expect(getByRole('link', { name: /watch on youtube/i })).toBeInTheDocument()
  })
})

describe('PeerTube', () => {
  const player = 'https://video.blender.org/videos/embed/wrEpKc4wSktR52Sa58tjw9'
  it('creates only the approved player on click', () => {
    const { getByRole, getByTitle, container } = render(
      <VideoEmbed
        platform='peertube'
        title='Clip'
        playerUrl={`${player}?p2p=0`}
      />,
    )
    expect(container.querySelector('iframe')).toBeNull()
    fireEvent.click(getByRole('button'))
    expect(getByTitle('Clip')).toHaveAttribute('src', `${player}?p2p=0`)
  })
  it.each([
    player,
    `${player}?p2p=1`,
    `${player}?p2p=0&p2p=1`,
    `${player.replace('video.blender.org', 'other.example')}?p2p=0`,
  ])('keeps the link for %s', playerUrl => {
    const { queryByRole, getByRole } = render(
      <VideoEmbed
        platform='peertube'
        playerUrl={playerUrl}
        itemUrl='https://example.com/'
      />,
    )
    expect(queryByRole('button')).toBeNull()
    expect(getByRole('link')).toHaveAttribute('href', 'https://example.com/')
  })
})

describe('native MP4', () => {
  it('starts playback on document load and restores the link on media error', () => {
    using queue = vi.spyOn(events, 'queueEvent').mockImplementation(() => {})
    const mp4Url = 'https://cdn.twit.tv/a.mp4'
    const { getByRole, getByTitle } = render(
      <VideoEmbed
        title='Clip'
        target={{ kind: 'post', id: 'post-id' }}
        mp4Url={mp4Url}
        itemUrl='https://twit.tv/'
      />,
    )
    fireEvent.click(getByRole('button'))
    const frame = getByTitle('Clip') as HTMLIFrameElement
    const player = document.implementation.createHTMLDocument()
    const video = player.createElement('video')
    player.body.append(video)
    const play = vi.spyOn(video, 'play').mockResolvedValue(undefined)
    vi.spyOn(frame, 'contentDocument', 'get').mockReturnValue(player)
    fireEvent.load(frame)
    expect(video.src).toBe(mp4Url)
    expect(play).toHaveBeenCalledOnce()
    expect(queue).not.toHaveBeenCalled()
    fireEvent(video, new Event('loadstart'))
    fireEvent(video, new Event('playing'))
    fireEvent(video, new Event('playing'))
    expect(queue).toHaveBeenCalledExactlyOnceWith({
      type: 'play',
      target_kind: 'post',
      target_id: 'post-id',
    })
    fireEvent(video, new Event('error'))
    expect(getByRole('link')).toHaveAttribute('href', 'https://twit.tv/')
  })

  it('loads the isolated native player only on click and falls back if unavailable', () => {
    const { container, getByRole, getByTitle } = render(
      <VideoEmbed
        title='Clip'
        mp4Url='https://cdn.twit.tv/a.mp4'
        itemUrl='https://twit.tv/'
      />,
    )
    expect(container.querySelector('iframe')).toBeNull()
    fireEvent.click(getByRole('button'))
    const frame = getByTitle('Clip')
    fireEvent.load(frame)
    expect(getByRole('link')).toHaveAttribute('href', 'https://twit.tv/')
  })
  it('rejects unreviewed media before offering play', () => {
    const { queryByRole } = render(
      <VideoEmbed
        mp4Url='https://cdn.twit.tv@other.example/a.mp4'
        itemUrl='https://twit.tv/'
      />,
    )
    expect(queryByRole('button')).toBeNull()
  })
})
