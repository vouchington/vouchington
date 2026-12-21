import { isUUID } from '@ts-shared/utils/validation-core'
import { returnNullForMissingEntity } from '@vouchington/api-client'

export async function readUuidEntity<T>(
  id: string,
  read: () => Promise<T>,
  options?: Parameters<typeof returnNullForMissingEntity>[1],
): Promise<T | null> {
  if (!isUUID(id)) return null
  return returnNullForMissingEntity(read(), options)
}
