import type { Report } from '@/lib/api/client/embedding-calibration'

export function StalePairs({ rows }: { rows: Report['rows'] }) {
  const stale = rows.filter(row => row.stale)
  if (!stale.length) return null
  return (
    <details>
      <summary>Stale scores are excluded. Sample again to refresh them.</summary>
      <ul>
        {stale.map(row => (
          <li
            key={row.id}
            className='break-words'
          >
            {row.left_text || 'Untitled'} · {row.right_text || 'Untitled'}
          </li>
        ))}
      </ul>
    </details>
  )
}
