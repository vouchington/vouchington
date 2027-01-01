import type { FediverseProvider } from '@/types/fediverse-search'

/** Product names, the same in every language. */
export const FEDIVERSE_PROVIDER_LABELS: Record<FediverseProvider, string> = {
  peertube: 'PeerTube',
  mastodon: 'Mastodon',
  lemmy: 'Lemmy',
  bluesky: 'Bluesky',
}
