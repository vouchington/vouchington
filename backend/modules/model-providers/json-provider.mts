import type { GenerateJsonRequest } from '@vouchington/ai/providers'
import {
  pollJsonBatch,
  submitJsonBatch,
  type VertexBatchTransport,
  type JsonBatchItem,
} from './batch.mts'
import { generateJson, type GenerateJsonOptions } from './generate.mts'
import type { ModelSelection } from './types.mts'

/** Bind the same model and credential for a direct call or a batch operation. */
export function createJsonProvider(
  selection: ModelSelection,
  apiKey?: string,
  vertex?: VertexBatchTransport,
) {
  return {
    generate<T>(request: GenerateJsonRequest<T>, options?: Omit<GenerateJsonOptions, 'apiKey'>) {
      if (selection.provider === 'gemini' && apiKey !== undefined)
        return generateJson(selection, request, { ...options, geminiApiKey: apiKey })
      return generateJson(selection, request, { ...options, apiKey })
    },
    submit<T>(items: readonly JsonBatchItem<T>[]) {
      return submitJsonBatch(selection, items, apiKey, vertex)
    },
    poll<T>(batchId: string, items: readonly JsonBatchItem<T>[]) {
      return pollJsonBatch(selection, batchId, items, apiKey, vertex)
    },
  }
}
