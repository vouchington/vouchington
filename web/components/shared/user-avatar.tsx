import { User } from 'lucide-react'
import { Avatar, AvatarImage, AvatarFallback } from '@/components/ui/avatar'
import { getPlacementImageUrl } from '@/lib/utils/image-url'
import { cn } from '@/lib/utils'
import type { ImagePlacementTuple } from '@/types/user'

type AvatarSize = 'sm' | 'md' | 'lg'

const SIZE_CLASSES: Record<AvatarSize, string> = {
  sm: 'h-6 w-6',
  md: 'h-10 w-10',
  lg: 'h-16 w-16',
}

const SIZE_PIXELS: Record<AvatarSize, number> = {
  sm: 48,
  md: 80,
  lg: 128,
}

const FALLBACK_ICON_CLASSES: Record<AvatarSize, string> = {
  sm: 'h-3.5 w-3.5',
  md: 'h-5 w-5',
  lg: 'h-8 w-8',
}

interface UserAvatarProps {
  profileImagePlacement?: ImagePlacementTuple | null
  username?: string | null
  size?: AvatarSize
  className?: string
}

export function UserAvatar({
  profileImagePlacement,
  username,
  size = 'md',
  className,
}: UserAvatarProps) {
  const trimmedUsername = username?.trim() ?? ''
  const initials = trimmedUsername.slice(0, 2).toUpperCase()

  return (
    <Avatar
      data-pw='user-avatar'
      className={cn(SIZE_CLASSES[size], className)}
    >
      {profileImagePlacement && (
        <AvatarImage
          src={getPlacementImageUrl(
            profileImagePlacement.placement_id,
            profileImagePlacement.placement_revision,
            profileImagePlacement.image_id,
            { width: SIZE_PIXELS[size] },
          )}
          alt={trimmedUsername}
        />
      )}
      <AvatarFallback className='bg-muted text-xs'>
        {initials || (
          <User
            className={FALLBACK_ICON_CLASSES[size]}
            aria-hidden='true'
          />
        )}
      </AvatarFallback>
    </Avatar>
  )
}
