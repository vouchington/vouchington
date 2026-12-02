const MAX_STORED_OBJECTS = 256

export type StoredObject = { name: string; generation: string; data: Buffer }

export function setBounded<K, V>(map: Map<K, V>, key: K, value: V, limit: number): void {
  if (map.has(key)) map.delete(key)
  else if (map.size >= limit) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
  map.set(key, value)
}

export async function readRequestBytes(
  body: RequestInit['body'] | ReadableStream<Uint8Array> | null | undefined,
): Promise<Buffer> {
  if (body == null) return Buffer.alloc(0)
  return Buffer.from(await new Response(body).arrayBuffer())
}

export async function drainRequestBody(
  body: RequestInit['body'] | ReadableStream<Uint8Array> | null | undefined,
): Promise<void> {
  if (body == null) return
  if (typeof body === 'object' && 'cancel' in body && typeof body.cancel === 'function') {
    await body.cancel()
    return
  }
  await new Response(body).body?.cancel()
}

export function createFakeGcsStore() {
  const objects = new Map<string, StoredObject>()
  let nextGeneration = 1

  const putObject = (name: string, data: Buffer): StoredObject => {
    const entry = { name, generation: String(nextGeneration++), data }
    setBounded(objects, name, entry, MAX_STORED_OBJECTS)
    return entry
  }

  return {
    objects,
    putObject,
    async handleRequest(
      url: URL,
      method: string,
      body: RequestInit['body'] | ReadableStream<Uint8Array> | null | undefined,
    ): Promise<Response | undefined> {
      if (method === 'POST' && /^\/upload\/storage\/v1\/b\/[^/]+\/o$/.test(url.pathname)) {
        const name = url.searchParams.get('name') ?? ''
        if (name.includes('/images/')) {
          await drainRequestBody(body)
          return Response.json({ name, generation: String(nextGeneration++), size: '0' })
        }
        const entry = putObject(name, await readRequestBytes(body))
        return Response.json({
          name: entry.name,
          generation: entry.generation,
          size: String(entry.data.byteLength),
        })
      }
      if (method === 'GET' && /^\/storage\/v1\/b\/[^/]+\/o$/.test(url.pathname)) {
        const prefix = url.searchParams.get('prefix') ?? ''
        const items: Array<{ name: string; generation: string; size: string }> = []
        for (const entry of objects.values()) {
          if (entry.name.startsWith(prefix)) {
            items.push({
              name: entry.name,
              generation: entry.generation,
              size: String(entry.data.byteLength),
            })
          }
        }
        return Response.json({ items })
      }
      const downloadMatch = /^\/storage\/v1\/b\/[^/]+\/o\/(.+)$/.exec(url.pathname)
      if (method === 'GET' && downloadMatch?.[1]) {
        const key = decodeURIComponent(downloadMatch[1])
        const generation = url.searchParams.get('generation')
        const entry = objects.get(key)
        if (!entry || (generation !== null && entry.generation !== generation)) {
          return new Response('Object not found', { status: 404 })
        }
        return new Response(new Uint8Array(entry.data), {
          status: 200,
          headers: { 'content-type': 'application/octet-stream' },
        })
      }
      return undefined
    },
  }
}
