import { useEffect, type RefObject } from 'react'
import { observePlayback } from '@/lib/api/client/reader-interaction'

// Server-rendered audio may have selected its source before hydration.
export function useAudioPlayback(
  ref: RefObject<HTMLAudioElement | null>,
  src: string,
  kind: 'post' | 'rss_feed_item',
  id: string | undefined,
) {
  useEffect(() => observePlayback(ref.current, kind, id), [ref, src, kind, id])
}
