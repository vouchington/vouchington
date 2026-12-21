import { render } from '@testing-library/react'
import type { ReactElement } from 'react'
import { MenuDialogHost } from '@/components/ui/menu-dialog'

export function renderMenuItem(item: ReactElement) {
  return render(item, { wrapper: MenuDialogHost })
}
