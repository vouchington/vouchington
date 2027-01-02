import 'server-only'

import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'
import { getContentLimits } from './api/server/content-limits'

export async function getReaderLimits() {
  // The root layout reports failures of this shared read and renders with defaults.
  const limits = await getContentLimits().catch(() => null)
  return limits?.reader ?? DEFAULT_READER_LIMITS
}

export async function readerPageSize(inline: boolean): Promise<number> {
  const limits = await getReaderLimits()
  return inline ? limits.inline_page_size : limits.compact_page_size
}
