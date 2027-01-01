// Form values are scalars or ordered lists of scalars, including explicit clears.
export function changedFields<T extends object>(
  saved: Partial<NoInfer<T>>,
  draft: T,
  unconfirmed?: ReadonlySet<string>,
): Partial<T> {
  const changes: Partial<T> = {}
  for (const key in draft) {
    if (!Object.hasOwn(draft, key)) continue
    const value = draft[key]
    const previous = saved[key]
    if (unconfirmed?.has(key)) {
      changes[key] = value
      continue
    }
    if (value === previous) continue
    if (
      Array.isArray(value) &&
      Array.isArray(previous) &&
      value.length === previous.length &&
      value.every((item, i) => item === previous[i])
    )
      continue
    changes[key] = value
  }
  return changes
}
