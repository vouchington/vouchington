export function openBroadcastChannel(name: string) {
  try {
    return typeof BroadcastChannel === 'function' ? new BroadcastChannel(name) : null
  } catch {
    // A restricted browsing context can deny access even when the API exists.
    return null
  }
}
