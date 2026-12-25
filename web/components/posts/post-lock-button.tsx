'use client'

import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { usePostLockToggle } from './use-post-lock-toggle'

interface PostLockButtonProps {
  postIdOrSlug: string
  lockedAt: string | null | undefined
  onLockChange?: ((isLocked: boolean) => void) | undefined
}

export function PostLockButton({ postIdOrSlug, lockedAt, onLockChange }: PostLockButtonProps) {
  const { isLocked, isPending, label, tooltip, handleToggle } = usePostLockToggle({
    postIdOrSlug,
    lockedAt,
    onLockChange,
  })

  return (
    <TooltipProvider delayDuration={0}>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            data-pw='post-lock-button-toggle'
            type='button'
            variant='outline'
            size='touchSm'
            aria-pressed={isLocked}
            disabled={isPending}
            onClick={handleToggle}
          >
            {label}
          </Button>
        </TooltipTrigger>
        <TooltipContent>{tooltip}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}
