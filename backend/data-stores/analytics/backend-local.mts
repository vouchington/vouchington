import path from 'node:path'
import {
  createJsonlPartitionWriter,
  type JsonlPartitionWriter,
} from '@vouchington/server-utils/jsonl-partition-writer'
import onError from '@modules/on-error'
import type { AnalyticsTableName, AnalyticsTableRegistry } from './tables.mts'

export function getAnalyticsLocalDir(): string {
  return process.env.ANALYTICS_LOCAL_DIR ?? './tmp/analytics'
}

interface BufferedAnalyticsRecord {
  table: AnalyticsTableName
  record: AnalyticsTableRegistry[AnalyticsTableName]
  toJSON(): AnalyticsTableRegistry[AnalyticsTableName]
}

// A server can retain its emitter across a module reset. Every copy of flush() must
// see the same buffered and in-flight writes for a given directory.
type LocalWriters = Map<string, JsonlPartitionWriter<BufferedAnalyticsRecord>>
const writersKey = Symbol.for('voucha.analytics.local.writers')
const state = globalThis as typeof globalThis & { [writersKey]?: LocalWriters }
state[writersKey] ??= new Map()
const writers = state[writersKey]

function getWriter(directory: string): JsonlPartitionWriter<BufferedAnalyticsRecord> {
  let writer = writers.get(directory)
  if (!writer) {
    writer = createJsonlPartitionWriter<BufferedAnalyticsRecord>({
      directory,
      partition: entry => path.join(entry.table, `${entry.record.event_date}.jsonl`),
      onError: error => {
        onError(error instanceof Error ? error : new Error(String(error), { cause: error }))
      },
    })
    writers.set(directory, writer)
  }
  return writer
}

export function writeRecord<T extends AnalyticsTableName>(
  table: T,
  record: AnalyticsTableRegistry[T],
): void {
  getWriter(getAnalyticsLocalDir()).write({
    table,
    record,
    toJSON() {
      return this.record
    },
  })
}

export async function flush(): Promise<void> {
  if (writers.size === 0) return
  const entries = [...writers.entries()]
  const results = await Promise.allSettled(entries.map(([, writer]) => writer.flush()))
  const currentDir = getAnalyticsLocalDir()
  for (const [directory] of entries) {
    if (directory !== currentDir) writers.delete(directory)
  }
  const failure = results.find(result => result.status === 'rejected')
  if (failure) throw failure.reason
}
