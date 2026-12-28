import { appendFileSync, readFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { createForkLeakDetector } from '@vouchington/vitest/diagnostics'

// --isolate keeps the PID but discards the global detector between files.
// Replay only completed checkpoints, never intermediate pool handshake samples.
// The coordinator owns a fresh private directory per run and removes it on exit.
export function createBunForkLeakDetector() {
  const directory = process.env.BUN_TEST_FORK_LEAK_DIR
  if (!directory || !isAbsolute(directory)) {
    throw new Error('Bun fork leak checks require an absolute BUN_TEST_FORK_LEAK_DIR for this run')
  }
  const file = join(directory, `${process.pid}.jsonl`)
  const detector = createForkLeakDetector()
  const history = readFileSync(file, { encoding: 'utf8', flag: 'a+' })
  for (const entry of history.split('\n')) {
    if (!entry) continue
    const [source, counts] = JSON.parse(entry) as [string, [string, number][]]
    detector.record(new Map(counts), source)
  }
  return {
    record(counts: ReadonlyMap<string, number>, source: string) {
      appendFileSync(file, `${JSON.stringify([source, [...counts]])}\n`)
      return detector.record(counts, source)
    },
  }
}
