import { ModelProviderError, type GenerateJsonRequest } from '@vouchington/ai/providers'
import { assertSupportedRequest } from './generate.mts'
import type { ModelSelection } from './types.mts'

export type JsonBatchItem<T> = { id: string; request: GenerateJsonRequest<T> }

export function assertBatchProvider({ provider }: ModelSelection) {
  if (provider !== 'openai' && provider !== 'anthropic')
    throw new ModelProviderError('unsupported-parameter', 'Unsupported batch provider.', {
      retryClass: 'permanent',
    })
}

export function assertBatchSubmission<T>(
  selection: ModelSelection,
  items: readonly JsonBatchItem<T>[],
) {
  assertBatchProvider(selection)
  if (!items.length || items.length > 50_000) throw new RangeError('Invalid batch size')
  const ids = new Set<string>()
  for (const { id, request } of items) {
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id) || ids.has(id))
      throw new ModelProviderError('invalid-request', 'Invalid batch item id', {
        retryClass: 'permanent',
      })
    ids.add(id)
    assertSupportedRequest(selection, request)
  }
}
