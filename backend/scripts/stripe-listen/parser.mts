import type { ingestStripeEvent } from '@services/stripe/events'

export type LocalStripeEvent = Parameters<typeof ingestStripeEvent>[0]

function isStripeEventPayload(value: unknown): value is LocalStripeEvent {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  return (
    record.object === 'event' &&
    typeof record.id === 'string' &&
    record.id.length > 0 &&
    typeof record.type === 'string' &&
    record.type.length > 0 &&
    typeof record.livemode === 'boolean'
  )
}

/**
 * Incrementally parses single-line or pretty-printed JSON objects from `stripe listen --format JSON`,
 * ignoring non-JSON CLI status text outside object braces.
 */
export function createStripeEventStreamParser(handlers: {
  onEvent: (event: LocalStripeEvent) => void
  onMalformed: (raw: string, err: unknown) => void
}): { push: (chunk: string) => void; flush: () => void } {
  let depth = 0
  let inString = false
  let escaped = false
  let buffer = ''
  let atLineStart = true

  function emitBufferedObject() {
    try {
      const parsed: unknown = JSON.parse(buffer)
      if (isStripeEventPayload(parsed)) {
        handlers.onEvent(parsed)
      } else {
        handlers.onMalformed(buffer, new Error('Parsed JSON object is not a Stripe event'))
      }
    } catch (err) {
      handlers.onMalformed(buffer, err)
    } finally {
      buffer = ''
    }
  }

  return {
    push(chunk: string) {
      for (const ch of chunk) {
        // A pretty-printed event indents every nested brace, so a `{` in column 0 while an object
        // is still open means that object never closed; drop it instead of swallowing this one.
        if (depth > 0 && ch === '{' && atLineStart) {
          handlers.onMalformed(buffer, new Error('Unterminated JSON object from stripe listen'))
          depth = 0
        }
        atLineStart = ch === '\n'

        if (depth === 0) {
          if (ch === '{') {
            depth = 1
            inString = false
            escaped = false
            buffer = '{'
          }
          continue
        }

        buffer += ch
        if (inString) {
          if (escaped) {
            escaped = false
          } else if (ch === '\\') {
            escaped = true
          } else if (ch === '"') {
            inString = false
          }
          continue
        }

        if (ch === '"') {
          inString = true
        } else if (ch === '{') {
          depth += 1
        } else if (ch === '}') {
          depth -= 1
          if (depth === 0) {
            emitBufferedObject()
          }
        }
      }
    },
    flush() {
      if (buffer.trim().length > 0) {
        try {
          handlers.onMalformed(
            buffer,
            new Error('Incomplete trailing JSON object from stripe listen'),
          )
        } finally {
          buffer = ''
          depth = 0
          inString = false
          escaped = false
        }
      }
    },
  }
}
