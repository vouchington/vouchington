import { throwSerializationConflict } from '@modules/utils/serialization-conflict'

export function throwPostWriteSerializationConflict(err: unknown): never {
  throwSerializationConflict(err, 'Conflicting post change; please retry.')
}
