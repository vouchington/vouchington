/**
 * Unified pagination module
 * Factory pattern for creating pagination parsers with declarative configuration
 */

export * from './cursors.mts'
export {
  decodeScopedPreciseTimestampCursor,
  decodeScopedTierPreciseUuidCursor,
  encodeScopedPreciseTimestampCursor,
  encodeScopedTierPreciseUuidCursor,
} from '@vouchington/pagination'
export type { PaginationRuntimeLimitBounds } from './parser.mts'
export { parseBoundedIntegerLimit } from './parser.mts'

// Re-export filter validators (for service layer use)
export * from './filters.mts'

export * from './factory.mts'
export * from './presets.mts'
