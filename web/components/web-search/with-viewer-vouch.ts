import type { UrlVouchSummary } from '@/types/api-responses'

/** The same page after the viewer vouches on `urlId`, or after `null` takes the vouch back. */
export function withViewerVouch(vouches: UrlVouchSummary, urlId: string | null): UrlVouchSummary {
  const change = Number(urlId !== null) - Number(vouches.viewer_vouch_url_id !== null)
  return {
    // A capped count is a lower bound, so one vouch more or less leaves it as it is.
    count: vouches.count_capped ? vouches.count : Math.max(0, vouches.count + change),
    count_capped: vouches.count_capped,
    viewer_vouch_url_id: urlId,
  }
}
