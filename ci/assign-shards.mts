export type FileSeconds = Readonly<Record<string, number>>

export function medianSeconds(values: readonly number[]): number {
  if (values.length === 0) throw new Error('median of recorded timings needs at least one value')
  const sorted = values.toSorted((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 1 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2
}

/**
 * Seconds for every file, with the median of the recorded timings standing in for a file that has
 * none. Throws when no file has a timing, because there is no median to use.
 */
export function secondsPerFile(
  files: readonly string[],
  timings: FileSeconds,
): Map<string, number> {
  const recorded = files.flatMap(file => (Object.hasOwn(timings, file) ? [timings[file]!] : []))
  const fallback = medianSeconds(recorded)
  return new Map(
    files.map(file => [file, Object.hasOwn(timings, file) ? timings[file]! : fallback]),
  )
}

/**
 * Longest-processing-time-first: sort files slowest first (ties by path), then give each to the
 * shard with the least total so far (ties to the lowest index). The same inputs always produce
 * the same lists, whatever order `files` arrives in.
 */
export function assignShards(
  files: readonly string[],
  timings: FileSeconds,
  shardTotal: number,
): string[][] {
  if (!Number.isInteger(shardTotal) || shardTotal < 1) {
    throw new Error(`shard total must be a positive integer, got: ${shardTotal}`)
  }
  const unique = [...new Set(files)]
  if (shardTotal > unique.length) {
    throw new Error(`shard total ${shardTotal} exceeds the ${unique.length} files to assign`)
  }
  for (const file of unique) {
    if (/\s/.test(file)) throw new Error(`file path must not contain whitespace: '${file}'`)
  }
  const seconds = secondsPerFile(unique, timings)
  const ordered = unique.toSorted(
    (a, b) => seconds.get(b)! - seconds.get(a)! || (a < b ? -1 : a > b ? 1 : 0),
  )
  const shards: string[][] = Array.from({ length: shardTotal }, () => [])
  const loads: number[] = Array.from({ length: shardTotal }, () => 0)
  for (const file of ordered) {
    const lightest = loads.indexOf(Math.min(...loads))
    shards[lightest]!.push(file)
    loads[lightest]! += seconds.get(file)!
  }
  return shards
}
