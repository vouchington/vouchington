import { appendFileSync, existsSync, mkdirSync, readFileSync, unlinkSync } from 'node:fs'
import { resolve } from 'node:path'
import type { RecordedApiRequest } from '@vouchington/playwright'

export interface ClientSend {
  headers: string
  request: { origin: string; method: string; path: string }
}

// Playwright clears test-results before a run. Only the sweep creates this directory.
export class ServerApiRequests {
  private readonly directory: string

  constructor(
    directory = resolve(import.meta.dirname, '../../../test-results/.server-api-requests'),
  ) {
    this.directory = directory
  }

  enable(): void {
    mkdirSync(this.directory, { recursive: true })
  }

  // Warm public configuration can leave an entire render with no outbound requests.
  begin(id: string | undefined): void {
    if (!id || !/^[a-f0-9-]{36}$/i.test(id) || !existsSync(this.directory)) return
    appendFileSync(resolve(this.directory, id), '')
  }

  record({ headers, request }: ClientSend, backend: string): void {
    if (request.origin !== backend || !request.path.startsWith('/api/')) return
    const id = /^x-request-id: ([a-f0-9-]{36})\r?$/im.exec(headers)?.[1]
    if (!id || !existsSync(this.directory)) return
    appendFileSync(resolve(this.directory, id), `${request.method} ${request.path}\n`)
  }

  take(id: string): RecordedApiRequest[] {
    if (!/^[a-f0-9-]{36}$/i.test(id)) throw new Error('Expected a Worker request ID')
    const file = resolve(this.directory, id)
    // Require evidence that the standalone server observed this document.
    if (!existsSync(file)) throw new Error(`No server API requests recorded for render ${id}`)
    const data = readFileSync(file, 'utf8')
    unlinkSync(file)
    if (!data) return []
    return data
      .trim()
      .split('\n')
      .map(line => {
        const [method, url] = line.split(' ')
        return { method, url }
      })
  }
}
