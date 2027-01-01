import 'server-only'

/** The inline response includes full article bodies. Keep its ceiling below the compact page cap. */
export function readerPageSize(inline: boolean): number {
  const value = Number(
    inline ? process.env.READER_INLINE_PAGE_SIZE : process.env.READER_COMPACT_PAGE_SIZE,
  )
  if (!Number.isSafeInteger(value) || value <= 0) return inline ? 10 : 25
  return Math.min(value, inline ? 25 : 100)
}
