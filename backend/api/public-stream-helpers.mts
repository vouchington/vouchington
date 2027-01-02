/**
 * Call before a publicly cached stream starts: a later failure cuts off a response marked public.
 * The other output promises get handlers in case one of the awaited lookups rejects.
 */
export async function awaitLookups(output: object, ...lookups: unknown[]) {
  void Promise.allSettled(Object.values(output))
  await Promise.all(lookups)
}
