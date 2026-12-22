import { useState } from 'react'

// Keep pending edits over the latest snapshot. A refresh that still shows the
// pre-save value shouldn't roll back a successful write.
export function useSettingsEdits<T extends object>(source: object, initial: T) {
  const [snapshot, setSnapshot] = useState({ source, saved: initial })
  const [edits, setEdits] = useState<Record<string, string | boolean>>({})
  if (snapshot.source !== source) setSnapshot({ source, saved: initial })

  async function save(
    field: keyof T & string,
    value: string | boolean,
    write: () => Promise<unknown>,
  ) {
    const previous = snapshot.saved[field]
    setEdits(current => ({ ...current, [field]: value }))
    try {
      await write()
      setSnapshot(current =>
        current.saved[field] === previous
          ? { ...current, saved: { ...current.saved, [field]: value } }
          : current,
      )
    } finally {
      setEdits(current => {
        const { [field]: _settled, ...next } = current
        return next
      })
    }
  }

  const settings: T = { ...snapshot.saved, ...edits }
  return { settings, pending: new Set(Object.keys(edits)), save }
}
