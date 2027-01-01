import { DynamicConfig } from '@data-stores/valkey'
import { DEFAULT_READER_LIMITS } from '@ts-shared/utils/reader-limits'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const readerMaxValues = {
  empty_page_limit: 10,
  inline_page_size: 25,
  compact_page_size: 100,
  read_batch_size: 100,
  read_delay_ms: 5000,
  scroll_window_ms: 5000,
  max_jump_percent: 500,
}

export const readerConfig = new DynamicConfig({
  key: 'reader-config',
  defaultFields: DEFAULT_READER_LIMITS,
  fieldTypes: {
    empty_page_limit: 'number',
    inline_page_size: 'number',
    compact_page_size: 'number',
    read_batch_size: 'number',
    read_delay_ms: 'number',
    scroll_window_ms: 'number',
    max_jump_percent: 'number',
  },
})

function readerLimit(field: keyof typeof DEFAULT_READER_LIMITS): number {
  return getBoundedPositiveIntegerField(readerConfig, field, {
    defaultValue: DEFAULT_READER_LIMITS[field],
    maxValue: readerMaxValues[field],
  })
}

export function getReaderLimits() {
  return {
    empty_page_limit: readerLimit('empty_page_limit'),
    inline_page_size: readerLimit('inline_page_size'),
    compact_page_size: readerLimit('compact_page_size'),
    read_batch_size: readerLimit('read_batch_size'),
    read_delay_ms: readerLimit('read_delay_ms'),
    scroll_window_ms: readerLimit('scroll_window_ms'),
    max_jump_percent: readerLimit('max_jump_percent'),
  }
}
