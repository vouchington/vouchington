import { DynamicConfig } from '@data-stores/valkey'
import { getBoundedPositiveIntegerField } from 'valkyries/dynamic-config'

const defaultFields = {
  enqueue_batch_size: 1000,
}

/** Hard ceilings for the current runtime configuration contract. */
export const findYourFriendsWorkMaxValues = {
  enqueue_batch_size: 10000,
}

export const findYourFriendsWorkConfig = new DynamicConfig({
  key: 'find-your-friends-work-config',
  fieldTypes: {
    enqueue_batch_size: 'number',
  },
  defaultFields,
})

export function getFindYourFriendsWorkLimit(field: keyof typeof defaultFields): number {
  return getBoundedPositiveIntegerField(findYourFriendsWorkConfig, field, {
    defaultValue: defaultFields[field],
    maxValue: findYourFriendsWorkMaxValues[field],
  })
}
