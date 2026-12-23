import type { SVGProps } from 'react'

type BrandIconProps = SVGProps<SVGSVGElement>

export function VouchaWordmarkIcon({ className, ...props }: BrandIconProps) {
  return (
    <svg
      xmlns='http://www.w3.org/2000/svg'
      viewBox='0 0 126 24'
      width='126'
      height='24'
      className={className}
      aria-label='Vouchington'
      role='img'
      {...props}
    >
      <path
        d='M2 3 L11 20 L20 3'
        stroke='currentColor'
        strokeWidth='2.5'
        fill='none'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <path
        d='M6.5 11.5 L11 20 L20 8'
        stroke='currentColor'
        strokeWidth='2.5'
        fill='none'
        strokeLinecap='round'
        strokeLinejoin='round'
      />
      <text
        x='24'
        y='18'
        fontFamily="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
        fontWeight='700'
        fontSize='17'
        fill='currentColor'
        // System fonts differ by up to 30% in width. A fixed length keeps the name inside the box.
        textLength='100'
        lengthAdjust='spacingAndGlyphs'
      >
        Vouchington
      </text>
    </svg>
  )
}
