import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

export const searchParamsMaxValues = { max_topic_search_terms: 5, max_name_words: 16 } as const

export const searchParamsConfig = new DynamicConfig({
  key: 'search-params-config',
  fieldTypes: { max_topic_search_terms: 'number', max_name_words: 'number' },
  defaultFields: searchParamsMaxValues,
})

export function getTopicSearchTermLimit(): number {
  return getBoundedPositiveIntegerField(searchParamsConfig, 'max_topic_search_terms', {
    defaultValue: searchParamsMaxValues.max_topic_search_terms,
    maxValue: searchParamsMaxValues.max_topic_search_terms,
  })
}

export function getNameWordLimit(): number {
  return getBoundedPositiveIntegerField(searchParamsConfig, 'max_name_words', {
    defaultValue: searchParamsMaxValues.max_name_words,
    maxValue: searchParamsMaxValues.max_name_words,
  })
}
