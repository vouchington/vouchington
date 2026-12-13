// Status retrieval gets its own minute. Four more minutes accommodate a large
// result stream (28,000 x 3 KiB takes ~69s at 10 Mb/s), leaving half the claim
// for grading, usage writes and checkpointing. Each row refreshes only the idle timer.
export class BatchDownload {
  readonly #controller = new AbortController()
  readonly signal: AbortSignal = this.#controller.signal
  readonly #abort = () =>
    this.#controller.abort(new DOMException('Batch download timed out', 'TimeoutError'))
  readonly #deadline = setTimeout(this.#abort, 240_000).unref()
  #idle?: NodeJS.Timeout

  async *rows<T>(source: AsyncIterable<T>) {
    this.#idle = setTimeout(this.#abort, 60_000).unref()
    try {
      for await (const row of source) {
        this.signal.throwIfAborted()
        this.#idle.refresh()
        yield row
      }
      // Some SDK streams end quietly on abort. Never commit a partial file.
      this.signal.throwIfAborted()
    } finally {
      clearTimeout(this.#idle)
    }
  }

  [Symbol.dispose]() {
    clearTimeout(this.#deadline)
    clearTimeout(this.#idle)
  }
}
