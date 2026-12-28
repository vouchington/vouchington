/** The top-bar inbox and the full list can both be open in the same document. */
type NotificationChange =
  | { kind: 'deleted'; id: string; wasUnread: boolean }
  | { kind: 'read-all'; hasMore: boolean }

const listeners = new Set<(userId: string, change: NotificationChange) => void>()

export function reportNotificationChange(userId: string, change: NotificationChange) {
  for (const listener of listeners) listener(userId, change)
}

export function subscribeNotificationChanges(
  userId: string,
  receive: (change: NotificationChange) => void,
) {
  function onChange(viewer: string, change: NotificationChange) {
    if (viewer === userId) receive(change)
  }
  listeners.add(onChange)
  return () => {
    listeners.delete(onChange)
  }
}
