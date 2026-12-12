import { DynamicConfig } from '@data-stores/valkey'

export const geminiTextConfig = new DynamicConfig({
  key: 'gemini-text',
  fieldTypes: { enabled: 'boolean' },
  defaultFields: { enabled: false },
})
