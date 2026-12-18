import { isValidElement, type ReactElement, type ReactNode } from 'react'
import { expect } from 'vitest'

export const isReactElementWithProps: (
  item: ReactNode,
) => item is ReactElement<Record<string, unknown>> = isValidElement

function getReactChildren(children: ReactNode): ReactNode[] {
  return children === null || children === undefined || typeof children === 'boolean'
    ? []
    : [children]
}

export function getElementChildren(element: ReactElement): ReactNode[] {
  const { children } = element.props as { children?: ReactNode }
  if (Array.isArray(children)) return children.flatMap(child => getReactChildren(child))
  return getReactChildren(children)
}

export function findDirectElementByType(element: ReactElement, type: string): ReactElement {
  const child = getElementChildren(element).find(
    item => isReactElementWithProps(item) && item.type === type,
  )

  expect(child).toBeDefined()
  return child as ReactElement
}

export function findScriptById(element: ReactElement, id: string): ReactElement {
  const script = getElementChildren(element).find(
    item => isReactElementWithProps(item) && item.type === 'script' && item.props.id === id,
  )

  expect(script).toBeDefined()
  return script as ReactElement
}
