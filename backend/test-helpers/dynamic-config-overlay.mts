type HoldableConfig = { holdFields?: (names: readonly string[]) => () => void }

/**
 * Keeps `names` out of valkyries' refresh, initialization and pub/sub writes until the returned
 * disposer runs, so a refreshed config never exposes the stored value over a test override.
 * Plain-object test configs (no `refresh`) are not held.
 */
export function holdDynamicConfigFieldsAcrossRefresh(
  config: object,
  names: readonly string[],
): () => void {
  if (typeof (config as { refresh?: unknown }).refresh !== 'function') return () => {}
  const { holdFields } = config as HoldableConfig
  if (typeof holdFields !== 'function') {
    throw new TypeError(
      'valkyries DynamicConfig has no holdFields; test overrides cannot survive refresh()',
    )
  }
  return holdFields.call(config, names)
}
