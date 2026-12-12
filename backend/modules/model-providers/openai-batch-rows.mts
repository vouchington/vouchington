import type { OpenAIResponseShape } from '@vouchington/ai/openai'
import type { OpenAIResponseLike } from '@vouchington/ai/providers'

type OpenAILine = {
  custom_id: string
  response?: {
    status_code: number
    body?: OpenAIResponseShape & Omit<OpenAIResponseLike, 'output_text'>
  } | null
  error?: { code?: string; type?: string } | null
}

async function* readLines(response: Response, limit: number) {
  if (!response.body) throw new Error('Missing batch result file')
  const decoder = new TextDecoder()
  let remainder = ''
  let count = 0
  for await (const chunk of response.body) {
    if (!(chunk instanceof Uint8Array)) throw new TypeError('Invalid batch result bytes')
    const lines = (remainder + decoder.decode(chunk, { stream: true })).split('\n')
    remainder = lines.pop()!
    for (const line of lines) {
      if (++count > limit) throw new Error('Unexpected batch result count')
      yield line
    }
  }
  remainder += decoder.decode()
  if (remainder) {
    if (count >= limit) throw new Error('Unexpected batch result count')
    yield remainder
  }
}

function parseLine(line: string): OpenAILine | undefined {
  try {
    const value: OpenAILine = JSON.parse(line)
    return typeof value?.custom_id === 'string' ? value : undefined
  } catch {
    // A broken line leaves just its item unresolved. Keep other paid responses.
    return undefined
  }
}

export async function* openAIBatchRows(response: Response, limit: number) {
  for await (const line of readLines(response, limit)) {
    yield parseLine(line)
  }
}
