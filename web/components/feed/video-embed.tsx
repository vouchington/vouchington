'use client'

import { peerTubePlayerUrl } from '@ts-shared/utils/peertube'
import { approvedMp4, nativeVideoPath } from '@ts-shared/utils/native-video'
import { useState } from 'react'
import { ProxiedImage as Image } from '@/components/shared/proxied-image'
import { Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useDidHydrate } from '@/hooks/use-did-hydrate'
import { useTranslations } from '@/lib/i18n/use-translations'
import { ExternalLink } from '@/components/ui/external-link'

interface VideoEmbedProps {
  /** Normalized platform slug; absent when the crawler could not identify one. */
  platform?: string | null
  mp4Url?: string
  playerUrl?: string | null
  thumbnailUrl?: string
  title?: string
  itemUrl?: string
}

function isSafeExternalUrl(url: string | undefined): url is string {
  if (!url) return false
  return url.startsWith('https://') || url.startsWith('http://')
}

function externalHostLabel(url: string | undefined): string | undefined {
  if (!url) return undefined
  try {
    return new URL(url).hostname.replace(/^www\./, '') || undefined
  } catch {
    return undefined
  }
}

function authorizedPlayerUrl(
  platform: string | null | undefined,
  url: string | null | undefined,
): string | undefined {
  if (!url) return undefined
  try {
    const parsed = new URL(url)
    const authority = /^https:\/\/([^/?#]+)/.exec(url)?.[1]
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      authority !== parsed.hostname
    ) {
      return undefined
    }
    if (platform === 'peertube') {
      const id = parsed.pathname.split('/').at(-1)
      return id && peerTubePlayerUrl(parsed.origin, id) === url ? url : undefined
    }
    if (
      (platform === 'youtube' &&
        parsed.origin === 'https://www.youtube-nocookie.com' &&
        parsed.pathname.startsWith('/embed/')) ||
      (platform === 'vimeo' &&
        parsed.origin === 'https://player.vimeo.com' &&
        parsed.pathname.startsWith('/video/'))
    ) {
      return parsed.toString()
    }
  } catch {
    // The caller tries an approved MP4 before falling back to the external link.
  }
  return undefined
}

export function VideoEmbed({
  mp4Url,
  platform,
  playerUrl,
  thumbnailUrl,
  title,
  itemUrl,
}: VideoEmbedProps) {
  const t = useTranslations()
  const [selected, setSelected] = useState<string>()
  const [failed, setFailed] = useState<string>()
  const isHydrated = useDidHydrate()
  // The API authorizes player URLs; this allowlist is a final defense at the iframe boundary.
  const embedUrl = authorizedPlayerUrl(platform, playerUrl)
  const safeItemUrl = isSafeExternalUrl(itemUrl) ? itemUrl : undefined
  // An unknown platform names the link by its host, so the label never ends in a blank.
  const platformLabel = platform
    ? platform.charAt(0).toUpperCase() + platform.slice(1)
    : externalHostLabel(safeItemUrl)

  const media = approvedMp4(mp4Url)
  const source = embedUrl ?? media
  if (!source || source === failed) {
    return (
      <div className='rounded-md border bg-muted/30 p-4'>
        {thumbnailUrl && (
          <Image
            src={thumbnailUrl}
            alt={title ?? ''}
            width={640}
            height={360}
            unoptimized
            className='mb-2 w-full rounded object-cover'
          />
        )}
        {safeItemUrl && platformLabel && (
          <ExternalLink
            data-pw='video-embed-watch-on-platform'
            href={safeItemUrl}
            className='text-sm text-primary hover:underline'
          >
            {t('extracted.feed.videoEmbed.watchOnPlatformlabel_e12193fa', { platformLabel })}
          </ExternalLink>
        )}
      </div>
    )
  }

  const videoTitle = title || t('extracted.feed.videoEmbed.video_d534be82')

  if (selected === source && !embedUrl) {
    return (
      <iframe
        className='aspect-video w-full rounded-md border'
        title={videoTitle}
        sandbox='allow-same-origin'
        allow='autoplay; fullscreen'
        src={nativeVideoPath}
        onLoad={event => {
          const video = event.currentTarget.contentDocument?.querySelector('video')
          if (!video) {
            setFailed(source)
            return
          }
          video.onerror = () => setFailed(source)
          video.src = source
          void video.play().catch(() => {
            // Autoplay restrictions leave the controls available for manual play.
            if (video.error) setFailed(source)
          })
        }}
      />
    )
  }

  if (selected === source) {
    return (
      <div className='aspect-video overflow-hidden rounded-md border'>
        {/* oxlint-disable react/iframe-missing-sandbox -- allow-same-origin is safe here: src is always an API-authorized cross-origin URL rechecked against approved providers, and CSP frame-src pins their origins */}
        <iframe
          src={embedUrl}
          title={videoTitle}
          className='h-full w-full'
          allowFullScreen
          sandbox='allow-scripts allow-same-origin allow-presentation allow-popups'
          allow='accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture'
          loading='lazy'
        />
        {/* oxlint-enable react/iframe-missing-sandbox */}
      </div>
    )
  }

  return (
    <div className='relative overflow-hidden rounded-md border bg-muted/30'>
      {thumbnailUrl ? (
        <Image
          src={thumbnailUrl}
          alt={title ?? ''}
          width={640}
          height={360}
          unoptimized
          className='aspect-video w-full object-cover'
        />
      ) : (
        <div className='flex aspect-video items-center justify-center bg-muted' />
      )}
      <Button
        type='button'
        variant='secondary'
        size='icon'
        className='absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 h-14 w-14 rounded-full opacity-90 hover:opacity-100'
        onClick={() => setSelected(source)}
        aria-label={t('extracted.feed.videoEmbed.playTitle_64010fec', { title: videoTitle })}
        disabled={!isHydrated}
        data-pw='video-embed-play-button'
      >
        <Play className='h-6 w-6' />
      </Button>
    </div>
  )
}
