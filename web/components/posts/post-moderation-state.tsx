import { Suspense, type ReactNode } from 'react'

export type PinState = { isCommunityMod: boolean; isPostPinned: boolean }
type RenderState = (state: Partial<PinState>) => ReactNode

async function ResolvedModerationState({
  pending,
  children,
}: {
  pending: Promise<PinState>
  children: RenderState
}) {
  return children(await pending)
}

export function PostModerationState({
  pending,
  initial,
  children,
}: {
  pending?: Promise<PinState>
  initial: Partial<PinState>
  children: RenderState
}) {
  if (!pending) return children(initial)
  return (
    <Suspense fallback={null}>
      <ResolvedModerationState pending={pending}>{children}</ResolvedModerationState>
    </Suspense>
  )
}
