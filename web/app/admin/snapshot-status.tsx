type SnapshotStatusProps = { loadedAt: string | null; disconnected: boolean }

export function SnapshotStatus({ loadedAt, disconnected }: SnapshotStatusProps) {
  return (
    <>
      {loadedAt && (
        <p>
          Loaded <time dateTime={loadedAt}>{new Date(loadedAt).toUTCString()}</time>
        </p>
      )}
      {disconnected && <output>Disconnected. Reload to reconnect.</output>}
    </>
  )
}
