import { appendFileSync, readFileSync, statSync, truncateSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createForkLeakDetector } from '@vouchington/vitest/diagnostics'

// Reject an oversized batch rather than dropping evidence to fit the limit.
const maxHistoryBytes = 4 * 1024 * 1024

function checkSize(bytes: number) {
  if (bytes > maxHistoryBytes)
    throw new Error('Bun fork leak history exceeds 4 MiB. Reduce the batch size.')
}

// --isolate keeps the PID but discards the global detector between files.
// Replay only completed checkpoints, never intermediate pool handshake samples.
// The coordinator owns a fresh private directory per run and removes it on exit.
export function createBunForkLeakDetector(
  append: (file: string, row: Buffer) => void = appendFileSync,
) {
  const directory = process.env.BUN_TEST_FORK_LEAK_DIR
  if (!directory || !isAbsolute(directory)) {
    throw new Error('Bun fork leak checks require an absolute BUN_TEST_FORK_LEAK_DIR for this run')
  }
  const file = join(directory, `${process.pid}.jsonl`)
  const detector = createForkLeakDetector()
  checkSize(statSync(file, { throwIfNoEntry: false })?.size ?? 0)
  const history = readFileSync(file, { flag: 'a+' })
  // The newline commits the entire record. Only an unfinished final write can
  // be discarded. A malformed committed checkpoint must still fail replay.
  let committed = history.lastIndexOf(10) + 1
  if (committed !== history.length) truncateSync(file, committed)
  for (const entry of history.toString('utf8', 0, committed).split('\n')) {
    if (!entry) continue
    const [source, counts] = JSON.parse(entry) as [string, [string, number][]]
    detector.record(new Map(counts), source)
  }
  return {
    record(counts: ReadonlyMap<string, number>, source: string) {
      const row = Buffer.from(`${JSON.stringify([source, [...counts]])}\n`)
      checkSize(committed + row.length)
      try {
        append(file, row)
      } catch (err) {
        // Keep subsequent tests in this isolate from appending to a torn row.
        truncateSync(file, committed)
        throw err
      }
      committed += row.length
      return detector.record(counts, source)
    },
  }
}
