import { DynamicConfig } from '@data-stores/valkey'

// Covers text generation and classifier decisions. It is on by default because the live
// classifiers have no other provider: while it is off they do not run.
export const geminiTextConfig = new DynamicConfig({
  key: 'gemini-text',
  fieldTypes: { enabled: 'boolean' },
  defaultFields: { enabled: true },
})
