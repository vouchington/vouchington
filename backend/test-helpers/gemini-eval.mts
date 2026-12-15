import { randomUUID } from 'node:crypto'
import { onTestFinished, vi } from 'vitest'
import { geminiTextConfig } from '../services/ai-usage/gemini-config.mts'
import { overrideDynamicConfigFieldsForTest } from './dynamic-config.mts'
import { installFakeVertex } from '../../dev/fake-vertex.mts'
import recorded from '../modules/model-providers/fixtures/gemini-json.json' with { type: 'json' }

export function evalVertex(
  invalidSecond = false,
  intercept?: Parameters<typeof installFakeVertex>[2],
) {
  onTestFinished(overrideDynamicConfigFieldsForTest(geminiTextConfig, { enabled: true }))
  const responseId = randomUUID()
  const answer = vi.fn<(key?: string) => unknown>((key?: string) => ({
    ...(!key && { responseId }),
    usageMetadata: recorded.usageMetadata,
    candidates: [
      {
        ...recorded.candidates[0],
        content: {
          role: 'model',
          parts: [
            {
              text:
                invalidSecond && key?.endsWith('_2')
                  ? '{}'
                  : '{"scores":[{"key":"a","probability":0.9},{"key":"none","probability":0.1}]}',
            },
          ],
        },
      },
    ],
  }))
  onTestFinished(installFakeVertex(process.env, answer, intercept))
  return { answer, responseId }
}
