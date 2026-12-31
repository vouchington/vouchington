export type AnalyticsColumnType =
  | 'timestamptz'
  | 'date'
  | 'string'
  | 'boolean'
  | 'int'
  | 'long'
  | 'double'

export interface AnalyticsColumn {
  readonly name: string
  readonly type: AnalyticsColumnType
  readonly required: boolean
}

/** One way a definition is allowed to differ from its record type, naming the field. */
export type AnalyticsKnownDifference = `${
  | 'missing-column'
  | 'extra-column'
  | 'type'
  | 'column-optional'
  | 'column-required'}:${string}`

export interface AnalyticsTableDefinition {
  /** In table order; a new table takes its Iceberg field ids from this order. */
  readonly columns: readonly AnalyticsColumn[]
  readonly knownDifferences?: readonly AnalyticsKnownDifference[]
}

/** Columns of {@link import('./table-records.mts').AnalyticsBaseRecord}. */
export const BASE_COLUMNS = [
  { name: 'event_time', type: 'timestamptz', required: true },
  { name: 'event_date', type: 'date', required: true },
  { name: 'event_id', type: 'string', required: true },
  { name: 'env', type: 'string', required: true },
] as const

type RecordKeys<R> = R extends unknown ? keyof R & string : never
/** The field's type across every member of a record union; `undefined` where a member lacks it. */
type RecordValue<R, K> = R extends unknown ? (K extends keyof R ? R[K] : undefined) : never

type ValueFamily<V> = [V] extends [Date]
  ? 'time'
  : [V] extends [string]
    ? 'string'
    : [V] extends [number]
      ? 'number'
      : [V] extends [boolean]
        ? 'boolean'
        : 'unsupported'

type ColumnFamily<T extends AnalyticsColumnType> = T extends 'timestamptz'
  ? 'time'
  : T extends 'date' | 'string'
    ? 'string'
    : T extends 'int' | 'long' | 'double'
      ? 'number'
      : 'boolean'

type FieldDifferences<K extends string, V, C extends AnalyticsColumn> =
  | (ValueFamily<NonNullable<V>> extends ColumnFamily<C['type']> ? never : `type:${K}`)
  | ([Extract<V, null | undefined>] extends [never]
      ? C['required'] extends true
        ? never
        : `column-optional:${K}`
      : C['required'] extends true
        ? `column-required:${K}`
        : never)

/** Every difference between record type `R` and columns `C`; `never` when they match. */
export type AnalyticsRecordDifferences<R, C extends readonly AnalyticsColumn[]> =
  | `missing-column:${Exclude<RecordKeys<R>, C[number]['name']>}`
  | `extra-column:${Exclude<C[number]['name'], RecordKeys<R>>}`
  | {
      [K in Extract<RecordKeys<R>, C[number]['name']>]: FieldDifferences<
        K,
        RecordValue<R, K>,
        Extract<C[number], { name: K }>
      >
    }[Extract<RecordKeys<R>, C[number]['name']>]
