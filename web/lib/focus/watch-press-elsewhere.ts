/**
 * Starts when a button is pressed whose result will take the focus. Call the returned function once
 * the result is there: it stops watching, and says whether the person pressed something since.
 */
export function watchPressElsewhere(): () => boolean {
  let hasPressed = false
  function onPointerDown() {
    hasPressed = true
  }
  document.addEventListener('pointerdown', onPointerDown, true)
  return () => {
    document.removeEventListener('pointerdown', onPointerDown, true)
    return hasPressed
  }
}
