type Boundary = { visible: boolean; bottom: number }

export function passedInlineReadBoundary(
  previous: Boundary | undefined,
  current: Boundary,
  fromUserScroll: boolean,
  viewportHeight: number,
  maxJumpPercent: number,
): boolean {
  return (
    !!previous?.visible &&
    !current.visible &&
    fromUserScroll &&
    previous.bottom > 0 &&
    current.bottom <= 0 &&
    previous.bottom - current.bottom <= (viewportHeight * maxJumpPercent) / 100
  )
}
