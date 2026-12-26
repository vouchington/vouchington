import { createWriteStream } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { HttpNoBodyError, HttpResponseSizeError } from '@vouchington/sentry'
import type { CrawlerHtmlTempFile } from './types.mts'

export async function writeResponseToTemporaryFile(
  response: Response,
  url: string,
  maxSizeBytes: number,
  signal?: AbortSignal,
): Promise<CrawlerHtmlTempFile> {
  if (!response.body) throw new HttpNoBodyError(url)
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'crawler-html-'))
  const filePath = path.join(tempDir, 'response.html')
  let byteLength = 0
  try {
    await pipeline(
      createResponseReadable(response.body),
      new Transform({
        transform(chunk: Buffer, _encoding, callback) {
          byteLength += chunk.length
          if (byteLength > maxSizeBytes) {
            callback(new HttpResponseSizeError(url, byteLength, maxSizeBytes))
            return
          }
          callback(null, chunk)
        },
      }),
      createWriteStream(filePath, { mode: 0o600 }),
      { signal },
    )
    let cleanedUp = false
    return {
      byteLength,
      cleanup: async () => {
        if (cleanedUp) return
        cleanedUp = true
        await rm(tempDir, { recursive: true, force: true })
      },
      filePath,
    }
  } catch (err) {
    await rm(tempDir, { recursive: true, force: true })
    throw err
  }
}

function createResponseReadable(body: ReadableStream<Uint8Array>): Readable {
  const reader = body.getReader()
  let reachedEnd = false
  let released = false
  const release = () => {
    if (released) return
    released = true
    reader.releaseLock()
  }
  return new Readable({
    read() {
      void reader
        .read()
        .then(result => {
          if (this.destroyed) return
          if (result.done) {
            reachedEnd = true
            release()
            this.push(null)
            return
          }
          this.push(result.value)
        })
        .catch((err: unknown) => this.destroy(err instanceof Error ? err : new Error(String(err))))
    },
    destroy(error, callback) {
      const finish = () => {
        try {
          release()
        } catch (err) {
          callback(error ?? (err instanceof Error ? err : new Error(String(err))))
          return
        }
        callback(error)
      }
      if (reachedEnd) {
        finish()
        return
      }
      void cancelReader(reader, finish)
    },
  })
}

async function cancelReader(
  reader: Pick<ReadableStreamDefaultReader<Uint8Array>, 'cancel'>,
  onComplete: () => void,
): Promise<void> {
  try {
    await reader.cancel()
  } catch {
    // Preserve the original stream error even when cancellation fails.
  }
  onComplete()
}
