import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import {
  RelationManagementAction,
  type RelationManagementActionConfig,
} from './relation-management-action'

/**
 * A row of a `RelationPages` list. When the row next to it is removed, the focus goes to the row and
 * not to one of its buttons: one more Enter would remove a row nobody chose.
 *
 * `relationAction` adds the button under the row. A card that holds the button itself leaves it out.
 */
export function RelationRow({
  id,
  relationAction,
  onRemoved,
  children,
}: {
  id: string
  relationAction?: RelationManagementActionConfig
  onRemoved?: (id: string) => void
  children: ReactNode
}) {
  return (
    <div
      className={cn(
        'rounded-md outline-none focus-visible:ring-2 focus-visible:ring-ring',
        relationAction && 'space-y-2',
      )}
      data-pw='relation-row'
      data-focus-row={id}
      data-focus-return
      tabIndex={-1}
    >
      {children}
      {relationAction ? (
        <RelationManagementAction
          entityId={id}
          config={relationAction}
          onRemoved={onRemoved}
        />
      ) : null}
    </div>
  )
}
