import { Readable } from 'node:stream'
import { downloadGcsObject } from '../gcs.mts'
import type { VertexBatchResultLine } from '../result-parser.mts'
import { boundedLines } from '../bounded-lines.mts'
import { MAX_RESULT_LINE_BYTES, resultByteLimit } from './result-limits.mts'
import type { BatchResultSource } from './result-source.mts'

/** Replay the same pinned generations without staging provider output on local disk. */
export async function* streamBatchResults(
  source: BatchResultSource,
): AsyncGenerator<VertexBatchResultLine> {
  const maxBytes = resultByteLimit(source.records, source.maxLineBytes)
  let totalBytes = 0
  async function* withByteBudget(stream: AsyncIterable<Uint8Array>) {
    for await (const bytes of stream) {
      totalBytes += bytes.byteLength
      if (totalBytes > maxBytes) throw new Error('Vertex results exceeded the admitted byte bound')
      yield bytes
    }
  }
  let rows = 0
  for (const object of source.objects) {
    // oxlint-disable-next-line no-await-in-loop -- consume one pinned shard at a time to bound memory.
    const response = await downloadGcsObject(object.name, source.endpoint, object.generation)
    if (!response.body) throw new Error('Vertex result object has no body')
    const stream = Readable.fromWeb(response.body as Parameters<typeof Readable.fromWeb>[0])
    try {
      // oxlint-disable-next-line no-await-in-loop -- each shard is streamed sequentially to bound memory.
      for await (const line of boundedLines(
        withByteBudget(stream),
        source.maxLineBytes ?? MAX_RESULT_LINE_BYTES,
        maxBytes,
      )) {
        if (!line.trim()) continue
        if (++rows > source.records)
          throw new Error('Vertex output exceeded its admitted record count')
        yield JSON.parse(line) as VertexBatchResultLine
      }
    } finally {
      stream.destroy()
    }
  }
}
